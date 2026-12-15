import React, { useState } from 'react';
import { CalendarOff, Moon, Plus, Repeat, Trash2 } from 'lucide-react';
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
  HolidayException,
  RoutineBlock,
  SleepConfig,
} from '../core/types';

interface RoutinesViewProps {
  sleepConfig: SleepConfig;
  routines: RoutineBlock[];
  holidays: HolidayException[];
  onUpdateSleepConfig: (config: SleepConfig) => void;
  onAddRoutine: (routine: RoutineBlock) => void;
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
  const [rtnError, setRtnError] = useState<string | null>(null);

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

  const handleAddRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    const label = rtnLabel.trim();
    if (!label) {
      setRtnError('Enter a label for the routine block.');
      return;
    }
    try {
      const startMinute = parseTimeToMinutes(rtnStart);
      const endMinute = parseTimeToMinutes(rtnEnd);
      if (startMinute === endMinute) {
        setRtnError('Start and end times cannot be identical.');
        return;
      }
      onAddRoutine({
        id: generateId('rtn'),
        label,
        daysOfWeek: rtnDays,
        startMinute,
        endMinute: endMinute === 0 ? 1440 : endMinute,
        enabled: true,
      });
      setRtnLabel('');
      setRtnError(null);
    } catch {
      setRtnError('Enter valid HH:MM times.');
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
    <div className="h-full overflow-y-auto bg-slate-50/50">
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-8">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Routine Masking & Clean Time Baseline
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Configure your sleep window, recurring non-goal obligations, and holiday
            exceptions. Recurring routines render in muted grey on the calendar and
            automatically suppress on holidays.
          </p>
        </div>

        {/* 1. Sleep & Waking Window */}
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Moon className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Sleep & Waking Baseline
              </h3>
            </div>
            <div className="text-xs text-slate-600 font-mono tabular-nums">
              Waking {formatDurationCompact(wakingMinutes)} · Sleep{' '}
              {formatDurationCompact(sleepMinutes)}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
            <div>
              <label
                htmlFor="sleep-target-select"
                className="block text-xs font-medium text-slate-700 mb-1.5"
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
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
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
                className="block text-xs font-medium text-slate-700 mb-1.5"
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
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="sleep-time-input"
                className="block text-xs font-medium text-slate-700 mb-1.5"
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
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </section>

        {/* 2. Recurring Routine Blocks */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Repeat className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Recurring Routine Blocks (Muted Grey)
              </h3>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {routines.filter((r) => r.enabled).length} active
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {routines.map((r) => (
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
                    className="rounded border-slate-300 text-slate-900"
                  />
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-medium ${
                        r.enabled ? 'text-slate-900' : 'text-slate-400 line-through'
                      }`}
                    >
                      {r.label}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {formatMinutesToTime(r.startMinute)}–
                      {formatMinutesToTime(r.endMinute)} ·{' '}
                      {r.daysOfWeek.map((d) => DAY_LABELS[d]).join(', ')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onDeleteRoutine(r.id)}
                  aria-label={`Delete routine ${r.label}`}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {/* Add Routine Form */}
          <form
            onSubmit={handleAddRoutine}
            className="pt-4 border-t border-slate-200 space-y-3"
          >
            {rtnError && (
              <p className="text-xs text-rose-700">{rtnError}</p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label
                  htmlFor="routine-label-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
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
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="routine-start-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Start
                </label>
                <input
                  id="routine-start-input"
                  type="time"
                  value={rtnStart}
                  onChange={(e) => setRtnStart(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="routine-end-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  End
                </label>
                <input
                  id="routine-end-input"
                  type="time"
                  value={rtnEnd}
                  onChange={(e) => setRtnEnd(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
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
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Routine
              </button>
            </div>
          </form>
        </section>

        {/* 3. Holiday / Date Exceptions */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <CalendarOff className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Holiday & Date Exceptions
              </h3>
            </div>
            <button
              type="button"
              onClick={handleMarkTodayHoliday}
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Suppress Today&apos;s Routines (Holiday)
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {holidays.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No holiday exceptions scheduled.
              </p>
            ) : (
              holidays.map((h) => (
                <div
                  key={h.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      {h.label}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                      {h.startDate === h.endDate
                        ? h.startDate
                        : `${h.startDate} to ${h.endDate}`}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteHoliday(h.id)}
                    aria-label={`Delete holiday ${h.label}`}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleAddHoliday}
            className="pt-4 border-t border-slate-200 space-y-3"
          >
            {holError && <p className="text-xs text-rose-700">{holError}</p>}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div className="md:col-span-2">
                <label
                  htmlFor="holiday-label-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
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
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="holiday-start-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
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
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="holiday-end-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  End Date
                </label>
                <input
                  id="holiday-end-input"
                  type="date"
                  value={holEnd}
                  onChange={(e) => setHolEnd(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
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
