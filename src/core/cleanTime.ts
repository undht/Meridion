import type {
  CalendarBlock,
  DayOfWeekKey,
  Goal,
  HolidayException,
  RoutineBlock,
  SessionLog,
  SleepConfig,
  TaskItem,
} from './types';

export interface MinuteInterval {
  start: number; // inclusive, 0..1440
  end: number; // exclusive, 0..1440
}

export interface ResolvedRoutineInstance {
  routineId: string;
  label: string;
  startMinute: number;
  endMinute: number;
  suppressedByHoliday: string | null;
}

export interface DayBudgetSummary {
  dateKey: string;
  wakingMinutes: number;
  routineMinutes: number;
  scheduledGoalMinutes: number;
  cleanTimeMinutes: number;
  isHoliday: boolean;
  holidayLabel: string | null;
  activeRoutines: ResolvedRoutineInstance[];
  suppressedRoutines: ResolvedRoutineInstance[];
}

export interface WeekBudgetSummary {
  weekStartKey: string;
  days: DayBudgetSummary[];
  wakingMinutes: number;
  routineMinutes: number;
  scheduledGoalMinutes: number;
  cleanTimeMinutes: number;
}

export interface GoalRealityAudit {
  goalId: string;
  goalTitle: string;
  color: Goal['color'];
  plannedMinutes: number;
  actualMinutes: number;
  driftMinutes: number; // actual - planned
  completedBlocks: number;
  abandonedBlocks: number;
}

export interface PlanVsRealitySummary {
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  totalDriftMinutes: number;
  byGoal: GoalRealityAudit[];
}

export function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(dateKey: string, deltaDays: number): string {
  const dt = parseDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateKey(dt);
}

export function getDayOfWeek(dateKey: string): number {
  return parseDateKey(dateKey).getDay(); // 0=Sun..6=Sat
}

/**
 * Returns Monday-anchored week start YYYY-MM-DD for any dateKey.
 */
export function getWeekStartKey(dateKey: string): string {
  const dt = parseDateKey(dateKey);
  const dow = dt.getDay(); // 0=Sun, 1=Mon...
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  dt.setDate(dt.getDate() + diffToMonday);
  return formatDateKey(dt);
}

export function getWeekDateKeys(weekStartKey: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStartKey, i));
}

export function formatDurationCompact(totalMinutes: number): string {
  const sign = totalMinutes < 0 ? '-' : '';
  const abs = Math.round(Math.abs(totalMinutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return `${sign}${m}m`;
  if (m === 0) return `${sign}${h}h`;
  return `${sign}${h}h ${m}m`;
}

/**
 * Merges overlapping or adjacent half-open intervals [start, end) within [0, 1440].
 */
export function mergeIntervals(intervals: MinuteInterval[]): MinuteInterval[] {
  const normalized = intervals
    .map((iv) => ({
      start: Math.max(0, Math.min(1440, Math.round(iv.start))),
      end: Math.max(0, Math.min(1440, Math.round(iv.end))),
    }))
    .filter((iv) => iv.end > iv.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (normalized.length === 0) return [];
  const merged: MinuteInterval[] = [normalized[0]];
  for (let i = 1; i < normalized.length; i++) {
    const curr = normalized[i];
    const prev = merged[merged.length - 1];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

export function totalIntervalMinutes(intervals: MinuteInterval[]): number {
  return mergeIntervals(intervals).reduce((sum, iv) => sum + (iv.end - iv.start), 0);
}

/**
 * Intersects two sets of intervals.
 */
export function intersectIntervals(
  a: MinuteInterval[],
  b: MinuteInterval[]
): MinuteInterval[] {
  const ma = mergeIntervals(a);
  const mb = mergeIntervals(b);
  const result: MinuteInterval[] = [];
  let i = 0;
  let j = 0;
  while (i < ma.length && j < mb.length) {
    const start = Math.max(ma[i].start, mb[j].start);
    const end = Math.min(ma[i].end, mb[j].end);
    if (end > start) {
      result.push({ start, end });
    }
    if (ma[i].end < mb[j].end) {
      i++;
    } else {
      j++;
    }
  }
  return result;
}

/**
 * Subtracts intervals `remove` from `base`.
 */
export function subtractIntervals(
  base: MinuteInterval[],
  remove: MinuteInterval[]
): MinuteInterval[] {
  const mBase = mergeIntervals(base);
  const mRem = mergeIntervals(remove);
  const out: MinuteInterval[] = [];

  for (const b of mBase) {
    let cursor = b.start;
    for (const r of mRem) {
      if (r.end <= cursor) continue;
      if (r.start >= b.end) break;
      if (r.start > cursor) {
        out.push({ start: cursor, end: Math.min(r.start, b.end) });
      }
      cursor = Math.max(cursor, r.end);
      if (cursor >= b.end) break;
    }
    if (cursor < b.end) {
      out.push({ start: cursor, end: b.end });
    }
  }
  return out;
}

/**
 * Computes the waking intervals within a 24-hour day [0, 1440) based on SleepConfig.
 * Example 1: wakeMinute=420 (07:00), sleepMinute=1380 (23:00) -> [{ start: 420, end: 1380 }] (16h)
 * Example 2: wakeMinute=540 (09:00), sleepMinute=60 (01:00) -> [{ start: 0, end: 60 }, { start: 540, end: 1440 }] (16h)
 */
export function getWakingIntervals(sleepConfig: SleepConfig): MinuteInterval[] {
  const wake = Math.max(0, Math.min(1439, sleepConfig.wakeMinute));
  const sleep = Math.max(0, Math.min(1439, sleepConfig.sleepMinute));
  if (wake === sleep) {
    const wakingTotal = Math.max(0, Math.min(1440, Math.round((24 - sleepConfig.sleepTargetHours) * 60)));
    return wakingTotal > 0 ? [{ start: 0, end: wakingTotal }] : [];
  }
  if (wake < sleep) {
    return [{ start: wake, end: sleep }];
  }
  // Waking window crosses midnight (e.g. wake 09:00, sleep 01:00 next morning)
  return mergeIntervals([
    { start: 0, end: sleep },
    { start: wake, end: 1440 },
  ]);
}

export function getSleepIntervals(sleepConfig: SleepConfig): MinuteInterval[] {
  return subtractIntervals([{ start: 0, end: 1440 }], getWakingIntervals(sleepConfig));
}

export function findHolidayForDate(
  dateKey: string,
  holidays: HolidayException[]
): HolidayException | null {
  for (const h of holidays) {
    if (dateKey >= h.startDate && dateKey <= h.endDate) {
      return h;
    }
  }
  return null;
}

function getRoutineWindowForDow(
  routine: RoutineBlock,
  dow: number
): { startMinute: number; endMinute: number } {
  const key = String(dow) as DayOfWeekKey;
  const override = routine.dayTimes?.[key];
  if (override) {
    return {
      startMinute: override.startMinute,
      endMinute: override.endMinute,
    };
  }
  return {
    startMinute: routine.startMinute,
    endMinute: routine.endMinute,
  };
}

/**
 * Expands recurring routines onto a specific dateKey, accurately handling:
 * - Standard same-day routines (startMinute < endMinute)
 * - Midnight-crossing routines (startMinute > endMinute): tail portion on next day (0..endMinute)
 *   and head portion on the starting day (startMinute..1440)
 * - Per-day time overrides (dayTimes) when a routine varies each day
 * - Holiday suppression on the date where the routine occurs.
 */
export function resolveRoutinesForDate(
  dateKey: string,
  routines: RoutineBlock[],
  holidays: HolidayException[]
): { active: ResolvedRoutineInstance[]; suppressed: ResolvedRoutineInstance[]; holiday: HolidayException | null } {
  const holiday = findHolidayForDate(dateKey, holidays);
  const dow = getDayOfWeek(dateKey);
  const prevDateKey = addDays(dateKey, -1);
  const prevDow = getDayOfWeek(prevDateKey);
  const prevHoliday = findHolidayForDate(prevDateKey, holidays);

  const active: ResolvedRoutineInstance[] = [];
  const suppressed: ResolvedRoutineInstance[] = [];

  for (const routine of routines) {
    if (!routine.enabled) continue;

    // 1. Routine starting on `dateKey`
    if (routine.daysOfWeek.includes(dow)) {
      const win = getRoutineWindowForDow(routine, dow);
      const start = win.startMinute;
      const end = win.endMinute > win.startMinute ? win.endMinute : 1440;
      if (end > start) {
        const instance: ResolvedRoutineInstance = {
          routineId: routine.id,
          label: routine.label,
          startMinute: start,
          endMinute: end,
          suppressedByHoliday: holiday ? holiday.label : null,
        };
        if (holiday) {
          suppressed.push(instance);
        } else {
          active.push(instance);
        }
      }
    }

    // 2. Overnight tail from `prevDateKey` (when startMinute > endMinute)
    if (routine.daysOfWeek.includes(prevDow)) {
      const prevWin = getRoutineWindowForDow(routine, prevDow);
      if (prevWin.endMinute < prevWin.startMinute && prevWin.endMinute > 0) {
        const suppressedBy = holiday?.label ?? prevHoliday?.label ?? null;
        const tailInstance: ResolvedRoutineInstance = {
          routineId: routine.id,
          label: `${routine.label} (cont.)`,
          startMinute: 0,
          endMinute: prevWin.endMinute,
          suppressedByHoliday: suppressedBy,
        };
        if (suppressedBy) {
          suppressed.push(tailInstance);
        } else {
          active.push(tailInstance);
        }
      }
    }
  }

  active.sort((a, b) => a.startMinute - b.startMinute);
  suppressed.sort((a, b) => a.startMinute - b.startMinute);

  return { active, suppressed, holiday };
}

export interface ResolvedTaskForDate {
  title: string;
  estimatedMinutes: number | null;
  completed: boolean;
  activeOnDate: boolean;
  isRoutine: boolean;
}

/**
 * Resolves a TaskItem for a specific calendar dateKey, applying per-day routine
 * variants (title/duration) and per-date completion tracking.
 */
export function getTaskDisplayForDate(
  task: TaskItem,
  dateKey: string
): ResolvedTaskForDate {
  const isRoutine = task.taskKind === 'routine';
  if (!isRoutine) {
    const activeOnDate = !task.dueDate || task.dueDate === dateKey;
    return {
      title: task.title,
      estimatedMinutes: task.estimatedMinutes ?? null,
      completed: task.completed,
      activeOnDate,
      isRoutine: false,
    };
  }

  const dow = getDayOfWeek(dateKey);
  const days = task.recurrenceDays && task.recurrenceDays.length > 0
    ? task.recurrenceDays
    : [0, 1, 2, 3, 4, 5, 6];
  const activeOnDate = days.includes(dow);
  const variant = task.dayVariants?.[String(dow) as DayOfWeekKey];
  const title = variant?.title?.trim() || task.title;
  const estimatedMinutes =
    variant && variant.estimatedMinutes !== undefined
      ? variant.estimatedMinutes
      : task.estimatedMinutes ?? null;
  const completed = Boolean(task.completedDates?.includes(dateKey));

  return {
    title,
    estimatedMinutes,
    completed,
    activeOnDate,
    isRoutine: true,
  };
}

/**
 * Exact Clean Time Scarcity Engine for a single day:
 *   Clean Time = Waking Intervals - Active Routines - Scheduled Goal Blocks
 * All overlaps (overlapping routines, routines partially outside waking hours,
 * or goal blocks overlapping routines) are resolved with pure set-interval math
 * so time is never double-subtracted.
 */
export function calculateDayBudget(
  dateKey: string,
  sleepConfig: SleepConfig,
  routines: RoutineBlock[],
  holidays: HolidayException[],
  blocks: CalendarBlock[]
): DayBudgetSummary {
  const wakingIntervals = getWakingIntervals(sleepConfig);
  const wakingMinutes = totalIntervalMinutes(wakingIntervals);

  const { active, suppressed, holiday } = resolveRoutinesForDate(
    dateKey,
    routines,
    holidays
  );

  const routineIntervalsRaw: MinuteInterval[] = active.map((r) => ({
    start: r.startMinute,
    end: r.endMinute,
  }));
  const routineInWaking = intersectIntervals(wakingIntervals, routineIntervalsRaw);
  const routineMinutes = totalIntervalMinutes(routineInWaking);

  const afterRoutines = subtractIntervals(wakingIntervals, routineInWaking);

  const dayGoalBlocks = blocks.filter((b) => b.date === dateKey);
  const goalIntervalsRaw: MinuteInterval[] = dayGoalBlocks.map((b) => ({
    start: b.startMinute,
    end: b.endMinute,
  }));
  // Scheduled goal time counted against remaining waking budget (after routines)
  const goalInAvailable = intersectIntervals(afterRoutines, goalIntervalsRaw);
  const scheduledGoalMinutes = totalIntervalMinutes(goalIntervalsRaw);

  const cleanIntervals = subtractIntervals(afterRoutines, goalInAvailable);
  const cleanTimeMinutes = totalIntervalMinutes(cleanIntervals);

  return {
    dateKey,
    wakingMinutes,
    routineMinutes,
    scheduledGoalMinutes,
    cleanTimeMinutes,
    isHoliday: holiday !== null,
    holidayLabel: holiday?.label ?? null,
    activeRoutines: active,
    suppressedRoutines: suppressed,
  };
}

export function calculateWeekBudget(
  weekStartKey: string,
  sleepConfig: SleepConfig,
  routines: RoutineBlock[],
  holidays: HolidayException[],
  blocks: CalendarBlock[]
): WeekBudgetSummary {
  const dateKeys = getWeekDateKeys(weekStartKey);
  const days = dateKeys.map((dk) =>
    calculateDayBudget(dk, sleepConfig, routines, holidays, blocks)
  );

  return {
    weekStartKey,
    days,
    wakingMinutes: days.reduce((s, d) => s + d.wakingMinutes, 0),
    routineMinutes: days.reduce((s, d) => s + d.routineMinutes, 0),
    scheduledGoalMinutes: days.reduce((s, d) => s + d.scheduledGoalMinutes, 0),
    cleanTimeMinutes: days.reduce((s, d) => s + d.cleanTimeMinutes, 0),
  };
}

/**
 * Computes Plan-vs-Reality audit metrics across a set of dates.
 */
export function calculatePlanVsReality(
  dateKeys: string[],
  blocks: CalendarBlock[],
  sessionLogs: SessionLog[],
  goals: Goal[]
): PlanVsRealitySummary {
  const dateSet = new Set(dateKeys);
  const goalMap = new Map(goals.map((g) => [g.id, g]));

  const relevantBlocks = blocks.filter(
    (b) => dateSet.has(b.date) || dateSet.has(b.plannedDate)
  );
  const relevantLogs = sessionLogs.filter((l) => dateSet.has(l.date));

  const perGoal = new Map<string, GoalRealityAudit>();

  const ensureGoalBucket = (goalId: string | null): GoalRealityAudit => {
    const key = goalId ?? '__unlinked__';
    let bucket = perGoal.get(key);
    if (!bucket) {
      const g = goalId ? goalMap.get(goalId) : undefined;
      bucket = {
        goalId: key,
        goalTitle: g ? g.title : 'Unlinked Execution',
        color: g ? g.color : 'blue',
        plannedMinutes: 0,
        actualMinutes: 0,
        driftMinutes: 0,
        completedBlocks: 0,
        abandonedBlocks: 0,
      };
      perGoal.set(key, bucket);
    }
    return bucket;
  };

  for (const b of relevantBlocks) {
    const bucket = ensureGoalBucket(b.goalId);
    bucket.plannedMinutes += Math.max(0, b.plannedEndMinute - b.plannedStartMinute);
  }

  for (const log of relevantLogs) {
    const bucket = ensureGoalBucket(log.goalId);
    bucket.actualMinutes += Math.max(0, log.actualMinutes);
    if (log.outcome === 'completed') {
      bucket.completedBlocks += 1;
    } else {
      bucket.abandonedBlocks += 1;
    }
  }

  const byGoal = Array.from(perGoal.values()).map((entry) => ({
    ...entry,
    driftMinutes: entry.actualMinutes - entry.plannedMinutes,
  }));

  const totalPlannedMinutes = byGoal.reduce((s, g) => s + g.plannedMinutes, 0);
  const totalActualMinutes = byGoal.reduce((s, g) => s + g.actualMinutes, 0);

  return {
    totalPlannedMinutes,
    totalActualMinutes,
    totalDriftMinutes: totalActualMinutes - totalPlannedMinutes,
    byGoal,
  };
}
