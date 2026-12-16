import React, { useState } from 'react';
import { X } from 'lucide-react';
import { formatDateKey } from '../core/cleanTime';
import { generateId } from '../core/security';
import type {
  DayOfWeekKey,
  Goal,
  TaskDayVariant,
  TaskItem,
} from '../core/types';

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatRecurrenceSummary(days: number[] | null | undefined): string {
  if (!days || days.length === 0 || days.length === 7) return 'Every day';
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join(',') === '1,2,3,4,5') return 'Weekdays';
  if (sorted.join(',') === '0,6') return 'Weekends';
  return sorted.map((d) => DAY_LABELS[d]).join(', ');
}

interface TaskModalProps {
  goals: Goal[];
  existingTask: TaskItem | null;
  defaultDate: string;
  existingTasksCount: number;
  onClose: () => void;
  onSave: (task: TaskItem) => void;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  goals,
  existingTask,
  defaultDate,
  existingTasksCount,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState(existingTask?.title ?? '');
  const [goalId, setGoalId] = useState<string>(existingTask?.goalId ?? '');
  const [taskKind, setTaskKind] = useState<'once' | 'routine'>(
    existingTask?.taskKind ?? 'once'
  );
  const [dueDate, setDueDate] = useState<string>(existingTask?.dueDate ?? '');
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>(
    existingTask?.recurrenceDays && existingTask.recurrenceDays.length > 0
      ? existingTask.recurrenceDays
      : [1, 2, 3, 4, 5]
  );
  const [useTime, setUseTime] = useState(
    Boolean(existingTask?.estimatedMinutes && existingTask.estimatedMinutes > 0)
  );
  const [minutes, setMinutes] = useState<number>(
    existingTask?.estimatedMinutes && existingTask.estimatedMinutes > 0
      ? existingTask.estimatedMinutes
      : 30
  );
  const [varyByDay, setVaryByDay] = useState(
    Boolean(
      existingTask?.dayVariants && Object.keys(existingTask.dayVariants).length > 0
    )
  );
  const [dayDrafts, setDayDrafts] = useState<
    Record<number, { title: string; minutes: string }>
  >(() => {
    const init: Record<number, { title: string; minutes: string }> = {};
    if (existingTask?.dayVariants) {
      for (const [k, v] of Object.entries(existingTask.dayVariants)) {
        if (v) {
          init[Number(k)] = {
            title: v.title ?? '',
            minutes: v.estimatedMinutes != null ? String(v.estimatedMinutes) : '',
          };
        }
      }
    }
    return init;
  });
  const [error, setError] = useState<string | null>(null);

  const toggleDay = (d: number) => {
    setRecurrenceDays((prev) =>
      prev.includes(d)
        ? prev.length > 1
          ? prev.filter((x) => x !== d)
          : prev
        : [...prev, d].sort((a, b) => a - b)
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Enter a task title.');
      return;
    }

    let dayVariants: Partial<Record<DayOfWeekKey, TaskDayVariant>> | null = null;
    if (taskKind === 'routine' && varyByDay) {
      const built: Partial<Record<DayOfWeekKey, TaskDayVariant>> = {};
      for (const d of recurrenceDays) {
        const draft = dayDrafts[d];
        if (!draft) continue;
        const dTitle = draft.title.trim();
        const dMinNum = draft.minutes.trim() ? Number(draft.minutes) : null;
        const clampedMin =
          dMinNum !== null && Number.isFinite(dMinNum) && dMinNum > 0
            ? Math.max(5, Math.min(1440, Math.round(dMinNum)))
            : undefined;
        if (dTitle || clampedMin !== undefined) {
          built[String(d) as DayOfWeekKey] = {
            ...(dTitle ? { title: dTitle } : {}),
            ...(clampedMin !== undefined ? { estimatedMinutes: clampedMin } : {}),
          };
        }
      }
      dayVariants = Object.keys(built).length > 0 ? built : null;
    }

    const baseMinutes = useTime
      ? Math.max(5, Math.min(1440, Math.round(minutes || 30)))
      : null;

    onSave({
      id: existingTask?.id ?? generateId('tsk'),
      goalId: goalId || null,
      parentId: existingTask?.parentId ?? null,
      title: trimmed,
      estimatedMinutes: baseMinutes,
      completed: existingTask?.completed ?? false,
      taskKind,
      dueDate: taskKind === 'once' ? dueDate || null : null,
      recurrenceDays: taskKind === 'routine' ? recurrenceDays : null,
      completedDates:
        taskKind === 'routine' ? existingTask?.completedDates ?? [] : undefined,
      dayVariants,
      order: existingTask?.order ?? existingTasksCount,
      createdAt: existingTask?.createdAt ?? new Date().toISOString(),
    });
  };

  const todayKey = formatDateKey(new Date());

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800 shrink-0">
          <h3 id="task-modal-title" className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            {existingTask ? 'Edit Task' : 'Create Task'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close task modal"
            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="task-modal-title-input"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
            >
              Task Title
            </label>
            <input
              id="task-modal-title-input"
              type="text"
              autoFocus
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                taskKind === 'routine'
                  ? 'e.g., Daily Workout or Inbox Zero'
                  : 'e.g., Submit expense report'
              }
              className="w-full px-3 py-2 text-sm bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          {/* One-off vs Routine Task Mode */}
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
              Schedule Type
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-zinc-950 rounded-lg border border-slate-200/80 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setTaskKind('once')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  taskKind === 'once'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                One-off Task
              </button>
              <button
                type="button"
                onClick={() => setTaskKind('routine')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  taskKind === 'routine'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                Routine (Repeats)
              </button>
            </div>
          </div>

          {taskKind === 'once' ? (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="task-due-date-input"
                  className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                >
                  Date (optional)
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDueDate(defaultDate || todayKey)}
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Set {defaultDate === todayKey ? 'Today' : defaultDate}
                  </button>
                  {dueDate && (
                    <button
                      type="button"
                      onClick={() => setDueDate('')}
                      className="text-slate-500 dark:text-zinc-400 hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <input
                id="task-due-date-input"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    Repeats On
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setRecurrenceDays([0, 1, 2, 3, 4, 5, 6])}
                      className="text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Every day
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecurrenceDays([1, 2, 3, 4, 5])}
                      className="text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Weekdays
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-1" role="group" aria-label="Repeat days">
                  {DAY_LABELS.map((lbl, idx) => {
                    const active = recurrenceDays.includes(idx);
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => toggleDay(idx)}
                        aria-pressed={active}
                        className={`flex-1 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                            : 'bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={varyByDay}
                    onChange={(e) => setVaryByDay(e.target.checked)}
                    className="rounded border-slate-300 dark:border-zinc-700 accent-slate-900 dark:accent-zinc-100"
                  />
                  <span>Vary task focus or duration each day</span>
                </label>

                {varyByDay && (
                  <div className="space-y-1.5 pt-1">
                    {recurrenceDays.map((d) => {
                      const draft = dayDrafts[d] ?? { title: '', minutes: '' };
                      return (
                        <div key={d} className="flex items-center gap-2">
                          <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 w-9 shrink-0">
                            {DAY_LABELS[d]}
                          </span>
                          <input
                            type="text"
                            maxLength={200}
                            value={draft.title}
                            onChange={(e) =>
                              setDayDrafts((prev) => ({
                                ...prev,
                                [d]: { title: e.target.value, minutes: draft.minutes },
                              }))
                            }
                            placeholder={title.trim() || `${DAY_LABELS[d]} focus (optional)`}
                            aria-label={`${DAY_LABELS[d]} task title`}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 border border-slate-300 dark:border-zinc-700 rounded-lg"
                          />
                          <input
                            type="number"
                            min={5}
                            max={1440}
                            step={5}
                            value={draft.minutes}
                            onChange={(e) =>
                              setDayDrafts((prev) => ({
                                ...prev,
                                [d]: { title: draft.title, minutes: e.target.value },
                              }))
                            }
                            placeholder="min"
                            aria-label={`${DAY_LABELS[d]} minutes`}
                            className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 border border-slate-300 dark:border-zinc-700 rounded-lg"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Optional Goal Link (only shown if there are goals and task isn't nested) */}
          {!existingTask?.parentId && (
            <div>
              <label
                htmlFor="task-goal-select"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                Link to Goal (optional)
              </label>
              <select
                id="task-goal-select"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 dark:border-zinc-700 rounded-lg bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
              >
                <option value="">Standalone (No goal)</option>
                {goals
                  .filter((g) => !g.archived)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Optional Time Estimate */}
          <div className="space-y-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useTime}
                onChange={(e) => setUseTime(e.target.checked)}
                className="rounded border-slate-300 dark:border-zinc-700 accent-slate-900 dark:accent-zinc-100"
              />
              <span>Set time estimate (optional)</span>
            </label>
            {useTime && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={5}
                  max={1440}
                  step={5}
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value) || 30)}
                  aria-label="Default minutes"
                  className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                />
                <span className="text-xs text-slate-500 dark:text-zinc-400">min</span>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
            >
              {existingTask ? 'Save Task' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
