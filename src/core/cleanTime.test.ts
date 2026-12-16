import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDayBudget,
  calculatePlanVsReality,
  calculateWeekBudget,
  getTaskDisplayForDate,
  getWakingIntervals,
  mergeIntervals,
  resolveRoutinesForDate,
} from './cleanTime';
import type {
  CalendarBlock,
  Goal,
  HolidayException,
  RoutineBlock,
  SessionLog,
  SleepConfig,
  TaskItem,
} from './types';

test('mergeIntervals collapses overlapping and adjacent intervals cleanly', () => {
  const merged = mergeIntervals([
    { start: 420, end: 600 },
    { start: 540, end: 720 },
    { start: 720, end: 780 },
    { start: 900, end: 960 },
  ]);
  assert.deepEqual(merged, [
    { start: 420, end: 780 },
    { start: 900, end: 960 },
  ]);
});

test('getWakingIntervals handles both standard and midnight-crossing sleep windows', () => {
  const standard: SleepConfig = {
    sleepTargetHours: 8,
    wakeMinute: 420, // 07:00
    sleepMinute: 1380, // 23:00
  };
  assert.deepEqual(getWakingIntervals(standard), [{ start: 420, end: 1380 }]);

  // Night owl: wakes 09:00 (540), sleeps 01:00 next morning (60) -> 16h waking split across midnight
  const nightOwl: SleepConfig = {
    sleepTargetHours: 8,
    wakeMinute: 540,
    sleepMinute: 60,
  };
  assert.deepEqual(getWakingIntervals(nightOwl), [
    { start: 0, end: 60 },
    { start: 540, end: 1440 },
  ]);
});

test('overlapping routines do not double-subtract from Clean Time', () => {
  const sleep: SleepConfig = {
    sleepTargetHours: 8,
    wakeMinute: 420, // 07:00
    sleepMinute: 1380, // 23:00 -> 960m (16h) waking
  };
  const routines: RoutineBlock[] = [
    {
      id: 'r1',
      label: 'Work',
      daysOfWeek: [1], // Monday (2026-12-14 is Monday)
      startMinute: 540, // 09:00
      endMinute: 900, // 15:00 (360m)
      enabled: true,
    },
    {
      id: 'r2',
      label: 'Overlapping Standup & Lunch',
      daysOfWeek: [1],
      startMinute: 720, // 12:00
      endMinute: 960, // 16:00 (union is 09:00..16:00 = 420m, NOT 600m!)
      enabled: true,
    },
  ];

  const budget = calculateDayBudget('2026-12-14', sleep, routines, [], []);
  assert.equal(budget.wakingMinutes, 960);
  assert.equal(budget.routineMinutes, 420);
  assert.equal(budget.cleanTimeMinutes, 540);
});

test('holiday date range suppresses all recurring routines and restores Clean Time', () => {
  const sleep: SleepConfig = {
    sleepTargetHours: 8,
    wakeMinute: 420,
    sleepMinute: 1380,
  };
  const routines: RoutineBlock[] = [
    {
      id: 'r1',
      label: 'Weekday Job',
      daysOfWeek: [1, 2, 3, 4, 5],
      startMinute: 480, // 08:00
      endMinute: 960, // 16:00 (480m)
      enabled: true,
    },
  ];
  const holidays: HolidayException[] = [
    {
      id: 'h1',
      label: 'Winter Break',
      startDate: '2026-12-15',
      endDate: '2026-12-17',
    },
  ];

  // Monday Dec 14: NOT a holiday -> routine active (480m)
  const mon = calculateDayBudget('2026-12-14', sleep, routines, holidays, []);
  assert.equal(mon.isHoliday, false);
  assert.equal(mon.routineMinutes, 480);
  assert.equal(mon.cleanTimeMinutes, 480);

  // Tuesday Dec 15: inside holiday -> routine suppressed! Full 960m clean time
  const tue = calculateDayBudget('2026-12-15', sleep, routines, holidays, []);
  assert.equal(tue.isHoliday, true);
  assert.equal(tue.holidayLabel, 'Winter Break');
  assert.equal(tue.routineMinutes, 0);
  assert.equal(tue.suppressedRoutines.length, 1);
  assert.equal(tue.cleanTimeMinutes, 960);
});

test('midnight-crossing routines split accurately across day boundary', () => {
  const routines: RoutineBlock[] = [
    {
      id: 'r_night',
      label: 'On-Call Shift',
      daysOfWeek: [1], // Starts Monday 22:00 -> Tuesday 02:00
      startMinute: 1320, // 22:00
      endMinute: 120, // 02:00
      enabled: true,
    },
  ];

  const mon = resolveRoutinesForDate('2026-12-14', routines, []);
  assert.equal(mon.active.length, 1);
  assert.equal(mon.active[0].startMinute, 1320);
  assert.equal(mon.active[0].endMinute, 1440);

  const tue = resolveRoutinesForDate('2026-12-15', routines, []);
  assert.equal(tue.active.length, 1);
  assert.equal(tue.active[0].startMinute, 0);
  assert.equal(tue.active[0].endMinute, 120);
});

test('calculateWeekBudget sums waking, routines, goal blocks, and clean time accurately', () => {
  const sleep: SleepConfig = {
    sleepTargetHours: 8,
    wakeMinute: 420,
    sleepMinute: 1380,
  };
  const routines: RoutineBlock[] = [
    {
      id: 'r1',
      label: 'Work',
      daysOfWeek: [1, 2, 3, 4, 5],
      startMinute: 540,
      endMinute: 1020, // 8h * 5 = 2400m
      enabled: true,
    },
  ];
  const blocks: CalendarBlock[] = [
    {
      id: 'b1',
      title: 'Deep Work',
      date: '2026-12-14',
      startMinute: 420,
      endMinute: 540, // 120m
      goalId: 'g1',
      taskId: null,
      color: 'blue',
      plannedDate: '2026-12-14',
      plannedStartMinute: 420,
      plannedEndMinute: 540,
      status: 'planned',
    },
  ];

  const week = calculateWeekBudget('2026-12-14', sleep, routines, [], blocks);
  assert.equal(week.wakingMinutes, 960 * 7);
  assert.equal(week.routineMinutes, 480 * 5);
  assert.equal(week.scheduledGoalMinutes, 120);
  assert.equal(week.cleanTimeMinutes, 960 * 7 - 480 * 5 - 120);
});

test('calculatePlanVsReality accurately computes per-goal drift minutes', () => {
  const goals: Goal[] = [
    {
      id: 'g1',
      title: 'Ship Release',
      description: '',
      targetDate: '2026-12-31',
      color: 'blue',
      priority: 'high',
      archived: false,
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];
  const blocks: CalendarBlock[] = [
    {
      id: 'b1',
      title: 'Core Work',
      date: '2026-12-15',
      startMinute: 420,
      endMinute: 510,
      goalId: 'g1',
      taskId: null,
      color: 'blue',
      plannedDate: '2026-12-15',
      plannedStartMinute: 420,
      plannedEndMinute: 510, // 90m planned
      status: 'abandoned',
    },
  ];
  const logs: SessionLog[] = [
    {
      id: 'l1',
      blockId: 'b1',
      goalId: 'g1',
      taskId: null,
      title: 'Core Work',
      date: '2026-12-15',
      actualStartMinute: 420,
      actualEndMinute: 480,
      plannedMinutes: 90,
      actualMinutes: 60, // -30m drift
      outcome: 'abandoned',
      quitReason: 'Interrupted by urgent production incident that needed immediate triage now',
      loggedAt: '2026-12-15T08:00:00Z',
    },
  ];

  const audit = calculatePlanVsReality(['2026-12-15'], blocks, logs, goals);
  assert.equal(audit.totalPlannedMinutes, 90);
  assert.equal(audit.totalActualMinutes, 60);
  assert.equal(audit.totalDriftMinutes, -30);
  assert.equal(audit.byGoal.length, 1);
  assert.equal(audit.byGoal[0].abandonedBlocks, 1);
});

test('resolveRoutinesForDate respects per-day dayTimes overrides', () => {
  const routines: RoutineBlock[] = [
    {
      id: 'r_shift',
      label: 'Study / Gym Block',
      daysOfWeek: [1, 2, 3], // Mon, Tue, Wed
      startMinute: 540, // default 09:00
      endMinute: 660, // default 11:00
      dayTimes: {
        '2': { startMinute: 1080, endMinute: 1200 }, // Tue: 18:00-20:00
      },
      enabled: true,
    },
  ];

  // Monday Dec 14 uses default 09:00-11:00
  const mon = resolveRoutinesForDate('2026-12-14', routines, []);
  assert.equal(mon.active.length, 1);
  assert.equal(mon.active[0].startMinute, 540);
  assert.equal(mon.active[0].endMinute, 660);

  // Tuesday Dec 15 uses override 18:00-20:00
  const tue = resolveRoutinesForDate('2026-12-15', routines, []);
  assert.equal(tue.active.length, 1);
  assert.equal(tue.active[0].startMinute, 1080);
  assert.equal(tue.active[0].endMinute, 1200);
});

test('getTaskDisplayForDate resolves dayVariants and per-date completions', () => {
  const routineTask: TaskItem = {
    id: 't_routine',
    goalId: null,
    parentId: null,
    title: 'Daily Practice',
    estimatedMinutes: 30,
    completed: false,
    taskKind: 'routine',
    recurrenceDays: [1, 3, 5],
    completedDates: ['2026-12-14'], // Completed Monday only
    dayVariants: {
      '1': { title: 'Monday Scales', estimatedMinutes: 45 },
      '3': { title: 'Wednesday Etudes', estimatedMinutes: null },
    },
    order: 0,
    createdAt: '2026-12-14T00:00:00Z',
  };

  // Monday Dec 14: active, uses variant title & 45m, marked completed
  const mon = getTaskDisplayForDate(routineTask, '2026-12-14');
  assert.equal(mon.activeOnDate, true);
  assert.equal(mon.title, 'Monday Scales');
  assert.equal(mon.estimatedMinutes, 45);
  assert.equal(mon.completed, true);

  // Tuesday Dec 15: not scheduled
  const tue = getTaskDisplayForDate(routineTask, '2026-12-15');
  assert.equal(tue.activeOnDate, false);
  assert.equal(tue.completed, false);

  // Wednesday Dec 16: active, uses variant title & explicit null duration, not completed
  const wed = getTaskDisplayForDate(routineTask, '2026-12-16');
  assert.equal(wed.activeOnDate, true);
  assert.equal(wed.title, 'Wednesday Etudes');
  assert.equal(wed.estimatedMinutes, null);
  assert.equal(wed.completed, false);

  // Friday Dec 18: active, falls back to base title & 30m
  const fri = getTaskDisplayForDate(routineTask, '2026-12-18');
  assert.equal(fri.activeOnDate, true);
  assert.equal(fri.title, 'Daily Practice');
  assert.equal(fri.estimatedMinutes, 30);
  assert.equal(fri.completed, false);
});

