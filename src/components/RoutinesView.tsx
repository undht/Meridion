import React, { useState } from 'react';
import { CalendarOff, Check, Moon, Pencil, Plus, Repeat, Trash2, X } from 'lucide-react';
import {
  formatDateKey,
  formatDurationCompact,
  getWakingIntervals,
  totalIntervalMinutes,
} from '../core/cleanTime';
import {
  formatMinutesToTime,
  generateId,
  parseTimeToMinutes,
} from '../core/security';
import type {
  DayOfWeekKey,
  HolidayException,
  RoutineBlock,
  RoutineDayTime,
  SleepConfig,
} from '../core/types';

interface RoutinesViewProps {
  sleepConfig: SleepConfig;
  routines: RoutineBlock[];
  holidays: HolidayException[];
  onUpdateSleepConfig: (config: SleepConfig) => void;
  onAddRoutine: (routine: RoutineBlock) => void;
  onUpdateRoutine: (routine: RoutineBlock) => void;
  onToggleRoutine: (routineId: string) => void;
  onDeleteRoutine: (routineId: string) => void;
  onAddHoliday: (holiday: HolidayException) => void;
  onDeleteHoliday: (holidayId: string) => void;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const RoutinesView: React.FC<RoutinesViewProps> = ({
  sleepConfig,
  routines,
  holidays,
  onUpdateSleepConfig,
  onAddRoutine,
  onUpdateRoutine,
  onToggleRoutine,
  onDeleteRoutine,
  onAddHoliday,
  onDeleteHoliday,
}) => {
  const todayKey = formatDateKey(new Date());

  // New routine form
  const [rtnLabel, setRtnLabel] = useState('');
  const [rtnStart, setRtnStart] = useState('09:00');
  const [rtnEnd, setRtnEnd] = useState('17:00');
  const [rtnDays, setRtnDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [rtnVaryByDay, setRtnVaryByDay] = useState(false);
  const [rtnDayTimeStrs, setRtnDayTimeStrs] = useState<
    Record<number, { start: string; end: string }>
  >({});
  const [rtnError, setRtnError] = useState<string | null>(null);

  // Inline routine editing state
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editStart, setEditStart] = useState('09:00');
  const [editEnd, setEditEnd] = useState('17:00');
  const [editDays, setEditDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [editVaryByDay, setEditVaryByDay] = useState(false);
  const [editDayTimeStrs, setEditDayTimeStrs] = useState<
    Record<number, { start: string; end: string }>
  >({});
  const [editError, setEditError] = useState<string | null>(null);

  // New holiday form
  const [holLabel, setHolLabel] = useState('');
  const [holStart, setHolStart] = useState(todayKey);
  const [holEnd, setHolEnd] = useState(todayKey);
  const [holError, setHolError] = useState<string | null>(null);

  const wakingMinutes = totalIntervalMinutes(getWakingIntervals(sleepConfig));
  const sleepMinutes = 1440 - wakingMinutes;

  const toggleDay = (d: number) => {
    setRtnDays((prev) =>
      prev.includes(d)
        ? prev.length > 1
          ? prev.filter((x) => x !== d)
          : prev
        : [...prev, d].sort((a, b) => a - b)
    );
  };

  const buildDayTimesPayload = (
    days: number[],
    fallbackStart: number,
    fallbackEnd: number,
    map: Record<number, { start: string; end: string }>
  ): Partial<Record<DayOfWeekKey, RoutineDayTime>> => {
    const result: Partial<Record<DayOfWeekKey, RoutineDayTime>> = {};
    for (const d of days) {
      const entry = map[d];
      const s = entry ? parseTimeToMinutes(entry.start) : fallbackStart;
      const rawE = entry ? parseTimeToMinutes(entry.end) : fallbackEnd;
      const e = rawE === 0 ? 1440 : rawE;
      if (s === e) {
        throw new Error(`Start and end times cannot be identical for ${DAY_LABELS[d]}.`);
      }
      result[String(d) as DayOfWeekKey] = { startMinute: s, endMinute: e };
    }
    return result;
  };

  const handleAddRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    const label = rtnLabel.trim();
    if (!label) {
      setRtnError('Enter a label for the routine block.');
      return;
    }
    try {
      const startMinute = parseTimeToMinutes(rtnStart);
      const rawEnd = parseTimeToMinutes(rtnEnd);
      const endMinute = rawEnd === 0 ? 1440 : rawEnd;
      if (startMinute === endMinute) {
        setRtnError('Start and end times cannot be identical.');
        return;
      }
      const dayTimes = rtnVaryByDay
        ? buildDayTimesPayload(rtnDays, startMinute, endMinute, rtnDayTimeStrs)
        : null;
      onAddRoutine({
        id: generateId('rtn'),
        label,
        daysOfWeek: rtnDays,
        startMinute,
        endMinute,
        dayTimes,
        enabled: true,
      });
      setRtnLabel('');
      setRtnVaryByDay(false);
      setRtnDayTimeStrs({});
      setRtnError(null);
    } catch (err) {
      setRtnError(
        err instanceof Error && err.message.includes('identical')
          ? err.message
          : 'Enter valid HH:MM times.'
      );
    }
  };

  const startEditingRoutine = (routine: RoutineBlock) => {
    const defStart = formatMinutesToTime(routine.startMinute);
    const defEnd = formatMinutesToTime(routine.endMinute === 1440 ? 0 : routine.endMinute);
    setEditingRoutineId(routine.id);
    setEditLabel(routine.label);
    setEditStart(defStart);
    setEditEnd(defEnd);
    setEditDays([...routine.daysOfWeek]);
    const hasDayTimes = Boolean(
      routine.dayTimes && Object.keys(routine.dayTimes).length > 0
    );
    setEditVaryByDay(hasDayTimes);
    const nextStrs: Record<number, { start: string; end: string }> = {};
    if (routine.dayTimes) {
      for (const [k, v] of Object.entries(routine.dayTimes)) {
        if (v) {
          nextStrs[Number(k)] = {
            start: formatMinutesToTime(v.startMinute),
            end: formatMinutesToTime(v.endMinute === 1440 ? 0 : v.endMinute),
          };
        }
      }
    }
    setEditDayTimeStrs(nextStrs);
    setEditError(null);
  };

  const toggleEditDay = (d: number) => {
    setEditDays((prev) =>
      prev.includes(d)
        ? prev.length > 1
          ? prev.filter((x) => x !== d)
          : prev
        : [...prev, d].sort((a, b) => a - b)
    );
  };

  const handleSaveEditedRoutine = (routine: RoutineBlock, e: React.FormEvent) => {
    e.preventDefault();
    const label = editLabel.trim();
    if (!label) {
      setEditError('Enter a label for the routine block.');
      return;
    }
    try {
      const startMinute = parseTimeToMinutes(editStart);
      const rawEnd = parseTimeToMinutes(editEnd);
      const endMinute = rawEnd === 0 ? 1440 : rawEnd;
      if (startMinute === endMinute) {
        setEditError('Start and end times cannot be identical.');
        return;
      }
      const dayTimes = editVaryByDay
        ? buildDayTimesPayload(editDays, startMinute, endMinute, editDayTimeStrs)
        : null;
      onUpdateRoutine({
        ...routine,
        label,
        startMinute,
        endMinute,
        dayTimes,
        daysOfWeek: editDays,
      });
      setEditingRoutineId(null);
      setEditError(null);
    } catch (err) {
      setEditError(
        err instanceof Error && err.message.includes('identical')
          ? err.message
          : 'Enter valid HH:MM times.'
      );
    }
  };

  const handleAddHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    const label = holLabel.trim();
    if (!label) {
      setHolError('Enter a holiday or exception label.');
      return;
    }
    if (holEnd < holStart) {
      setHolError('End date must be on or after start date.');
      return;
    }
    onAddHoliday({
      id: generateId('hol'),
      label,
      startDate: holStart,
      endDate: holEnd,
    });
    setHolLabel('');
    setHolError(null);
  };

  const handleMarkTodayHoliday = () => {
    onAddHoliday({
      id: generateId('hol'),
      label: 'Personal Off Day',
      startDate: todayKey,
      endDate: todayKey,
    });
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50 dark:bg-[#121214]">
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-8">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Routine Masking & Clean Time Baseline
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
            Configure your sleep window, recurring non-goal obligations, and holiday
            exceptions. Recurring routines render in muted grey on the calendar and
            automatically suppress on holidays.
          </p>
        </div>

        {/* 1. Sleep & Waking Window */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <Moon className="w-4 h-4 text-slate-600 dark:text-zinc-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Sleep & Waking Baseline
              </h3>
            </div>
            <div className="text-xs text-slate-600 dark:text-zinc-400 font-mono tabular-nums">
              Waking {formatDurationCompact(wakingMinutes)} · Sleep{' '}
              {formatDurationCompact(sleepMinutes)}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
            <div>
              <label
                htmlFor="sleep-target-select"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
              >
                Daily Sleep Target
              </label>
              <select
                id="sleep-target-select"
                value={sleepConfig.sleepTargetHours}
                onChange={(e) => {
                  const hrs = Number(e.target.value);
                  const nextSleepMin =
                    (sleepConfig.wakeMinute - hrs * 60 + 1440) % 1440;
                  onUpdateSleepConfig({
                    ...sleepConfig,
                    sleepTargetHours: hrs,
                    sleepMinute: nextSleepMin,
                  });
                }}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 dark:border-zinc-700 rounded-lg bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
              >
                {[6, 7, 7.5, 8, 8.5, 9, 10].map((h) => (
                  <option key={h} value={h}>
                    {h} hours / night
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="wake-time-input"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
              >
                Wake Time
              </label>
              <input
                id="wake-time-input"
                type="time"
                value={formatMinutesToTime(sleepConfig.wakeMinute)}
                onChange={(e) => {
                  try {
                    const wakeMinute = parseTimeToMinutes(e.target.value);
                    onUpdateSleepConfig({ ...sleepConfig, wakeMinute });
                  } catch {
                    // ignore partial edit
                  }
                }}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="sleep-time-input"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
              >
                Sleep Time
              </label>
              <input
                id="sleep-time-input"
                type="time"
                value={formatMinutesToTime(sleepConfig.sleepMinute)}
                onChange={(e) => {
                  try {
                    const sleepMinute = parseTimeToMinutes(e.target.value);
                    onUpdateSleepConfig({ ...sleepConfig, sleepMinute });
                  } catch {
                    // ignore partial edit
                  }
                }}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
              />
            </div>
          </div>
        </section>

        {/* 2. Recurring Routine Blocks */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <Repeat className="w-4 h-4 text-slate-600 dark:text-zinc-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Recurring Routine Blocks (Muted Grey)
              </h3>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
              {routines.filter((r) => r.enabled).length} active
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-zinc-800">
            {routines.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400 py-3">
                No recurring routines configured yet.
              </p>
            ) : (
              routines.map((r) => {
              const isEditing = editingRoutineId === r.id;
              if (isEditing) {
                return (
                  <form
                    key={r.id}
                    onSubmit={(e) => handleSaveEditedRoutine(r, e)}
                    className="py-3.5 space-y-3 bg-slate-50/70 dark:bg-zinc-800/60 -mx-2 px-3 rounded-lg"
                  >
                    {editError && (
                      <p className="text-xs text-rose-700 dark:text-rose-400">{editError}</p>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div className="md:col-span-2">
                        <label
                          htmlFor={`edit-routine-label-${r.id}`}
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          Routine Label
                        </label>
                        <input
                          id={`edit-routine-label-${r.id}`}
                          type="text"
                          maxLength={100}
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`edit-routine-start-${r.id}`}
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          Start
                        </label>
                        <input
                          id={`edit-routine-start-${r.id}`}
                          type="time"
                          value={editStart}
                          onChange={(e) => setEditStart(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`edit-routine-end-${r.id}`}
                          className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                        >
                          End
                        </label>
                        <input
                          id={`edit-routine-end-${r.id}`}
                          type="time"
                          value={editEnd}
                          onChange={(e) => setEditEnd(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div
                        className="flex items-center gap-1"
                        role="group"
                        aria-label="Edit days of week"
                      >
                        {DAY_LABELS.map((lbl, idx) => {
                          const active = editDays.includes(idx);
                          return (
                            <button
                              key={lbl}
                              type="button"
                              onClick={() => toggleEditDay(idx)}
                              aria-pressed={active}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                                active
                                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                                  : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800'
                              }`}
                            >
                              {lbl}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer select-none mr-2">
                          <input
                            type="checkbox"
                            checked={editVaryByDay}
                            onChange={(e) => setEditVaryByDay(e.target.checked)}
                            className="rounded border-slate-300 dark:border-zinc-700 accent-slate-900 dark:accent-zinc-100"
                          />
                          <span>Vary hours by day</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRoutineId(null);
                            setEditError(null);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Save
                        </button>
                      </div>
                    </div>

                    {editVaryByDay && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 dark:border-zinc-700/70">
                        {editDays.map((d) => {
                          const entry = editDayTimeStrs[d] ?? {
                            start: editStart,
                            end: editEnd,
                          };
                          return (
                            <div
                              key={d}
                              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-700"
                            >
                              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300 w-8 shrink-0">
                                {DAY_LABELS[d]}
                              </span>
                              <input
                                type="time"
                                value={entry.start}
                                onChange={(e) =>
                                  setEditDayTimeStrs((prev) => ({
                                    ...prev,
                                    [d]: { start: e.target.value, end: entry.end },
                                  }))
                                }
                                aria-label={`${DAY_LABELS[d]} start time`}
                                className="flex-1 min-w-0 px-1.5 py-1 text-[11px] font-mono bg-transparent text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded"
                              />
                              <span className="text-[11px] text-slate-400">–</span>
                              <input
                                type="time"
                                value={entry.end}
                                onChange={(e) =>
                                  setEditDayTimeStrs((prev) => ({
                                    ...prev,
                                    [d]: { start: entry.start, end: e.target.value },
                                  }))
                                }
                                aria-label={`${DAY_LABELS[d]} end time`}
                                className="flex-1 min-w-0 px-1.5 py-1 text-[11px] font-mono bg-transparent text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </form>
                );
              }

              const hasDayTimes = Boolean(
                r.dayTimes && Object.keys(r.dayTimes).length > 0
              );

              return (
                <div
                  key={r.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={() => onToggleRoutine(r.id)}
                      aria-label={`Enable routine ${r.label}`}
                      className="rounded border-slate-300 dark:border-zinc-600 text-slate-900"
                    />
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium ${
                          r.enabled
                            ? 'text-slate-900 dark:text-zinc-100'
                            : 'text-slate-400 dark:text-zinc-500 line-through'
                        }`}
                      >
                        {r.label}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums mt-0.5">
                        {hasDayTimes
                          ? r.daysOfWeek
                              .map((d) => {
                                const dt = r.dayTimes?.[String(d) as DayOfWeekKey];
                                const s = dt ? dt.startMinute : r.startMinute;
                                const e = dt ? dt.endMinute : r.endMinute;
                                return `${DAY_LABELS[d]} ${formatMinutesToTime(s)}–${formatMinutesToTime(e)}`;
                              })
                              .join(' · ')
                          : `${formatMinutesToTime(r.startMinute)}–${formatMinutesToTime(r.endMinute)} · ${r.daysOfWeek.map((d) => DAY_LABELS[d]).join(', ')}`}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEditingRoutine(r)}
                      aria-label={`Edit routine ${r.label}`}
                      title="Edit routine"
                      className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-slate-800 dark:hover:text-zinc-200 rounded"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRoutine(r.id)}
                      aria-label={`Delete routine ${r.label}`}
                      title="Delete routine"
                      className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
            )}
          </div>

          {/* Add Routine Form */}
          <form
            onSubmit={handleAddRoutine}
            className="pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-3"
          >
            {rtnError && (
              <p className="text-xs text-rose-700 dark:text-rose-400">{rtnError}</p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label
                  htmlFor="routine-label-input"
                  className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                >
                  Routine Label
                </label>
                <input
                  id="routine-label-input"
                  type="text"
                  maxLength={100}
                  value={rtnLabel}
                  onChange={(e) => setRtnLabel(e.target.value)}
                  placeholder="e.g., Commute & Day Job"
                  className="w-full px-3 py-1.5 text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-300 dark:border-zinc-700 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="routine-start-input"
                  className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                >
                  Start
                </label>
                <input
                  id="routine-start-input"
                  type="time"
                  value={rtnStart}
                  onChange={(e) => setRtnStart(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="routine-end-input"
                  className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                >
                  End
                </label>
                <input
                  id="routine-end-input"
                  type="time"
                  value={rtnEnd}
                  onChange={(e) => setRtnEnd(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1" role="group" aria-label="Days of week">
                  {DAY_LABELS.map((lbl, idx) => {
                    const active = rtnDays.includes(idx);
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => toggleDay(idx)}
                        aria-pressed={active}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                            : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rtnVaryByDay}
                    onChange={(e) => setRtnVaryByDay(e.target.checked)}
                    className="rounded border-slate-300 dark:border-zinc-700 accent-slate-900 dark:accent-zinc-100"
                  />
                  <span>Vary hours each day</span>
                </label>
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Routine
              </button>
            </div>

            {rtnVaryByDay && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2">
                {rtnDays.map((d) => {
                  const entry = rtnDayTimeStrs[d] ?? {
                    start: rtnStart,
                    end: rtnEnd,
                  };
                  return (
                    <div
                      key={d}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800"
                    >
                      <span className="text-xs font-medium text-slate-700 dark:text-zinc-300 w-8 shrink-0">
                        {DAY_LABELS[d]}
                      </span>
                      <input
                        type="time"
                        value={entry.start}
                        onChange={(e) =>
                          setRtnDayTimeStrs((prev) => ({
                            ...prev,
                            [d]: { start: e.target.value, end: entry.end },
                          }))
                        }
                        aria-label={`${DAY_LABELS[d]} start time`}
                        className="flex-1 min-w-0 px-1.5 py-1 text-[11px] font-mono bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700 rounded"
                      />
                      <span className="text-[11px] text-slate-400">–</span>
                      <input
                        type="time"
                        value={entry.end}
                        onChange={(e) =>
                          setRtnDayTimeStrs((prev) => ({
                            ...prev,
                            [d]: { start: entry.start, end: e.target.value },
                          }))
                        }
                        aria-label={`${DAY_LABELS[d]} end time`}
                        className="flex-1 min-w-0 px-1.5 py-1 text-[11px] font-mono bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700 rounded"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </form>
        </section>

        {/* 3. Holiday / Date Exceptions */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <CalendarOff className="w-4 h-4 text-slate-600 dark:text-zinc-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Holiday & Date Exceptions
              </h3>
            </div>
            <button
              type="button"
              onClick={handleMarkTodayHoliday}
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-900/60 rounded-lg transition-colors whitespace-nowrap"
            >
              Suppress Today&apos;s Routines (Holiday)
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-zinc-800">
            {holidays.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400 py-3">
                No holiday exceptions scheduled.
              </p>
            ) : (
              holidays.map((h) => (
                <div
                  key={h.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {h.label}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 mt-0.5">
                      {h.startDate === h.endDate
                        ? h.startDate
                        : `${h.startDate} to ${h.endDate}`}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteHoliday(h.id)}
                    aria-label={`Delete holiday ${h.label}`}
                    className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleAddHoliday}
            className="pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-3"
          >
            {holError && <p className="text-xs text-rose-700 dark:text-rose-400">{holError}</p>}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div className="md:col-span-2">
                <label
                  htmlFor="holiday-label-input"
                  className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                >
                  Holiday / Break Label
                </label>
                <input
                  id="holiday-label-input"
                  type="text"
                  maxLength={100}
                  value={holLabel}
                  onChange={(e) => setHolLabel(e.target.value)}
                  placeholder="e.g., National Holiday or PTO"
                  className="w-full px-3 py-1.5 text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-300 dark:border-zinc-700 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="holiday-start-input"
                  className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                >
                  Start Date
                </label>
                <input
                  id="holiday-start-input"
                  type="date"
                  value={holStart}
                  onChange={(e) => {
                    setHolStart(e.target.value);
                    if (holEnd < e.target.value) setHolEnd(e.target.value);
                  }}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="holiday-end-input"
                  className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
                >
                  End Date
                </label>
                <input
                  id="holiday-end-input"
                  type="date"
                  value={holEnd}
                  onChange={(e) => setHolEnd(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Holiday Exception
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
