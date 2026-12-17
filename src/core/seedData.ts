import { addDays, formatDateKey, getWeekStartKey } from './cleanTime';
import { CURRENT_SCHEMA_VERSION } from './security';
import type { WorkspaceState } from './types';

const SEED_ROUTINE_IDS = new Set([
  'rtn_day_morning',
  'rtn_day_afternoon',
  'rtn_evening_reset',
]);
const SEED_HOLIDAY_IDS = new Set(['hol_recharge']);
const SEED_GOAL_IDS = new Set([
  'goal_product_v2',
  'goal_studio',
  'goal_conditioning',
]);
const SEED_BLOCK_IDS = new Set([
  'blk_today_morning',
  'blk_today_evening',
  'blk_tomorrow_morning',
  'blk_tomorrow_eve',
  'blk_yesterday_done',
  'blk_week_end',
]);
const SEED_NOTE_IDS = new Set([
  'note_weekly_priorities',
  'note_arch_principles',
  'note_studio_bom',
  'note_reading_queue',
]);

export function createEmptyWorkspaceState(): WorkspaceState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sleepConfig: {
      sleepTargetHours: 8,
      wakeMinute: 420, // 07:00
      sleepMinute: 1380, // 23:00
    },
    routines: [],
    holidays: [],
    goals: [],
    tasks: [],
    blocks: [],
    sessionLogs: [],
    notes: [],
    personalization: {
      motto: '',
      accentColor: 'blue',
      coverImageId: null,
      showCoverBanner: false,
    },
  };
}

export function isUntouchedSeedWorkspace(state: WorkspaceState): boolean {
  const hasSeedData =
    state.goals.length > 0 ||
    state.routines.length > 0 ||
    state.blocks.length > 0 ||
    state.notes.length > 0;
  if (!hasSeedData) return false;
  return (
    state.routines.every((r) => SEED_ROUTINE_IDS.has(r.id)) &&
    state.holidays.every((h) => SEED_HOLIDAY_IDS.has(h.id)) &&
    state.goals.every((g) => SEED_GOAL_IDS.has(g.id)) &&
    state.blocks.every((b) => SEED_BLOCK_IDS.has(b.id)) &&
    state.notes.every((n) => SEED_NOTE_IDS.has(n.id))
  );
}

export function createSeedWorkspaceState(referenceDate = new Date()): WorkspaceState {
  const today = formatDateKey(referenceDate);
  const weekStart = getWeekStartKey(today);
  const tomorrow = addDays(today, 1);
  const yesterday = addDays(today, -1);
  const holidayStart = addDays(today, 10);
  const holidayEnd = addDays(today, 13);
  const nowIso = referenceDate.toISOString();

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sleepConfig: {
      sleepTargetHours: 8,
      wakeMinute: 420, // 07:00
      sleepMinute: 1380, // 23:00
    },
    routines: [
      {
        id: 'rtn_day_morning',
        label: 'Daytime Obligations — Morning',
        daysOfWeek: [1, 2, 3, 4, 5],
        startMinute: 510, // 08:30
        endMinute: 750, // 12:30
        enabled: true,
      },
      {
        id: 'rtn_day_afternoon',
        label: 'Daytime Obligations — Afternoon',
        daysOfWeek: [1, 2, 3, 4, 5],
        startMinute: 810, // 13:30
        endMinute: 1020, // 17:00
        enabled: true,
      },
      {
        id: 'rtn_evening_reset',
        label: 'Dinner & Household Reset',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        startMinute: 1080, // 18:00
        endMinute: 1140, // 19:00
        enabled: true,
      },
    ],
    holidays: [
      {
        id: 'hol_recharge',
        label: 'Quarterly Recharge Break',
        startDate: holidayStart,
        endDate: holidayEnd,
      },
    ],
    goals: [
      {
        id: 'goal_product_v2',
        title: 'Ship Xeonium Architecture Release',
        description:
          'Complete core specification, local-first storage migration, and end-to-end performance audit before launch.',
        targetDate: addDays(today, 28),
        color: 'blue',
        priority: 'high',
        archived: false,
        createdAt: nowIso,
      },
      {
        id: 'goal_studio',
        title: 'Home Office & Acoustics Overhaul',
        description:
          'Build desk cable tray, mount acoustic panels, and calibrate lighting for deep work sessions.',
        targetDate: addDays(today, 42),
        color: 'emerald',
        priority: 'medium',
        archived: false,
        createdAt: nowIso,
      },
      {
        id: 'goal_conditioning',
        title: 'Half-Marathon Conditioning Block',
        description:
          'Consistent aerobic base, threshold intervals, and mobility maintenance across 10 weeks.',
        targetDate: addDays(today, 65),
        color: 'amber',
        priority: 'medium',
        archived: false,
        createdAt: nowIso,
      },
    ],
    tasks: [
      // Goal 1: 4 levels deep hierarchy demonstrating arbitrary depth
      {
        id: 'tsk_p1',
        goalId: 'goal_product_v2',
        parentId: null,
        title: 'Phase 1: Core Data & Security Specification',
        estimatedMinutes: 180,
        completed: false,
        order: 0,
        createdAt: nowIso,
      },
      {
        id: 'tsk_p1_1',
        goalId: 'goal_product_v2',
        parentId: 'tsk_p1',
        title: 'Finalize strict schema validation & checksum contract',
        estimatedMinutes: 90,
        completed: false,
        order: 0,
        createdAt: nowIso,
      },
      {
        id: 'tsk_p1_1_1',
        goalId: 'goal_product_v2',
        parentId: 'tsk_p1_1',
        title: 'Write prototype-pollution stripping & canonical JSON tests',
        estimatedMinutes: 45,
        completed: true,
        order: 0,
        createdAt: nowIso,
      },
      {
        id: 'tsk_p1_1_2',
        goalId: 'goal_product_v2',
        parentId: 'tsk_p1_1',
        title: 'Verify WebP canvas re-encoding strips EXIF metadata',
        estimatedMinutes: 45,
        completed: false,
        order: 1,
        createdAt: nowIso,
      },
      {
        id: 'tsk_p1_1_2_1',
        goalId: 'goal_product_v2',
        parentId: 'tsk_p1_1_2',
        title: 'Add magic-byte test fixtures for PNG, JPEG, and malformed SVG',
        estimatedMinutes: 30,
        completed: false,
        order: 0,
        createdAt: nowIso,
      },
      {
        id: 'tsk_p1_2',
        goalId: 'goal_product_v2',
        parentId: 'tsk_p1',
        title: 'Benchmark virtualized tree scroll under 1,000 nested items',
        estimatedMinutes: 60,
        completed: false,
        order: 1,
        createdAt: nowIso,
      },
      {
        id: 'tsk_p2',
        goalId: 'goal_product_v2',
        parentId: null,
        title: 'Phase 2: Release Checklist & Local Backup Verification',
        estimatedMinutes: 90,
        completed: false,
        order: 1,
        createdAt: nowIso,
      },
      {
        id: 'tsk_p2_1',
        goalId: 'goal_product_v2',
        parentId: 'tsk_p2',
        title: 'Verify SHA-256 checksum mismatch rejection on tampered JSON',
        estimatedMinutes: 45,
        completed: true,
        order: 0,
        createdAt: nowIso,
      },
      {
        id: 'tsk_p2_2',
        goalId: 'goal_product_v2',
        parentId: 'tsk_p2',
        title: 'Run offline restore dry-run from downloaded backup bundle',
        estimatedMinutes: 45,
        completed: false,
        order: 1,
        createdAt: nowIso,
      },

      // Goal 2
      {
        id: 'tsk_s1',
        goalId: 'goal_studio',
        parentId: null,
        title: 'Measure room reflections & map panel mounting points',
        estimatedMinutes: 60,
        completed: true,
        order: 0,
        createdAt: nowIso,
      },
      {
        id: 'tsk_s2',
        goalId: 'goal_studio',
        parentId: null,
        title: 'Install under-desk power raceway and label cables',
        estimatedMinutes: 90,
        completed: false,
        order: 1,
        createdAt: nowIso,
      },
      {
        id: 'tsk_s2_1',
        goalId: 'goal_studio',
        parentId: 'tsk_s2',
        title: 'Mount steel cable tray with vibration-damping washers',
        estimatedMinutes: 45,
        completed: false,
        order: 0,
        createdAt: nowIso,
      },

      // Goal 3
      {
        id: 'tsk_c1',
        goalId: 'goal_conditioning',
        parentId: null,
        title: 'Tempo Run — 8 km at 4:45/km pace',
        estimatedMinutes: 60,
        completed: true,
        order: 0,
        createdAt: nowIso,
      },
      {
        id: 'tsk_c2',
        goalId: 'goal_conditioning',
        parentId: null,
        title: 'Long Aerobic Run — 14 km Zone 2',
        estimatedMinutes: 90,
        completed: false,
        order: 1,
        createdAt: nowIso,
      },
    ],
    blocks: [
      {
        id: 'blk_today_morning',
        title: 'Verify WebP canvas re-encoding & magic bytes',
        date: today,
        startMinute: 435, // 07:15
        endMinute: 510, // 08:30 (planned 07:00-08:15 -> shows subtle ghost drift!)
        goalId: 'goal_product_v2',
        taskId: 'tsk_p1_1_2',
        color: 'blue',
        plannedDate: today,
        plannedStartMinute: 420,
        plannedEndMinute: 495,
        status: 'completed',
      },
      {
        id: 'blk_today_evening',
        title: 'Benchmark virtualized tree scroll (1,000 items)',
        date: today,
        startMinute: 1170, // 19:30
        endMinute: 1260, // 21:00
        goalId: 'goal_product_v2',
        taskId: 'tsk_p1_2',
        color: 'blue',
        plannedDate: today,
        plannedStartMinute: 1170,
        plannedEndMinute: 1260,
        status: 'planned',
      },
      {
        id: 'blk_tomorrow_morning',
        title: 'Long Aerobic Run — 14 km Zone 2',
        date: tomorrow,
        startMinute: 420, // 07:00
        endMinute: 510, // 08:30
        goalId: 'goal_conditioning',
        taskId: 'tsk_c2',
        color: 'amber',
        plannedDate: tomorrow,
        plannedStartMinute: 420,
        plannedEndMinute: 510,
        status: 'planned',
      },
      {
        id: 'blk_tomorrow_eve',
        title: 'Install under-desk power raceway',
        date: tomorrow,
        startMinute: 1155, // 19:15
        endMinute: 1245, // 20:45
        goalId: 'goal_studio',
        taskId: 'tsk_s2',
        color: 'emerald',
        plannedDate: tomorrow,
        plannedStartMinute: 1155,
        plannedEndMinute: 1245,
        status: 'planned',
      },
      {
        id: 'blk_yesterday_done',
        title: 'Tempo Run — 8 km at 4:45/km pace',
        date: yesterday,
        startMinute: 435, // 07:15
        endMinute: 495, // 08:15
        goalId: 'goal_conditioning',
        taskId: 'tsk_c1',
        color: 'amber',
        plannedDate: yesterday,
        plannedStartMinute: 420,
        plannedEndMinute: 480,
        status: 'completed',
      },
      {
        id: 'blk_week_end',
        title: 'Offline restore dry-run & QA checklist',
        date: addDays(weekStart, 5), // Saturday
        startMinute: 570, // 09:30
        endMinute: 690, // 11:30
        goalId: 'goal_product_v2',
        taskId: 'tsk_p2_2',
        color: 'blue',
        plannedDate: addDays(weekStart, 5),
        plannedStartMinute: 570,
        plannedEndMinute: 690,
        status: 'planned',
      },
    ],
    sessionLogs: [
      {
        id: 'log_today_1',
        blockId: 'blk_today_morning',
        goalId: 'goal_product_v2',
        taskId: 'tsk_p1_1_2',
        title: 'Verify WebP canvas re-encoding & magic bytes',
        date: today,
        actualStartMinute: 435,
        actualEndMinute: 500,
        plannedMinutes: 75,
        actualMinutes: 65,
        outcome: 'completed',
        loggedAt: nowIso,
      },
      {
        id: 'log_yesterday_1',
        blockId: 'blk_yesterday_done',
        goalId: 'goal_conditioning',
        taskId: 'tsk_c1',
        title: 'Tempo Run — 8 km at 4:45/km pace',
        date: yesterday,
        actualStartMinute: 435,
        actualEndMinute: 490,
        plannedMinutes: 60,
        actualMinutes: 55,
        outcome: 'completed',
        loggedAt: nowIso,
      },
    ],
    notes: [
      {
        id: 'note_weekly_priorities',
        title: 'Weekly Execution Priorities',
        content:
          '- [x] Lock down strict CSP and zero-trust JSON validation\n- [x] Verify Clean Time math across midnight & holidays\n- [ ] Complete 14 km aerobic run before Friday\n- [ ] Finish under-desk cable management tray',
        color: 'amber',
        pinned: true,
        updatedAt: nowIso,
      },
      {
        id: 'note_arch_principles',
        title: 'Execution Rules of Thumb',
        content:
          '- Protect the first 90 minutes of waking Clean Time before checking messages.\n- Routine blocks stay muted grey so actual goal commitments stand out.\n- Review weekly goals and tasks every Sunday evening to recalibrate estimates.',
        color: 'white',
        pinned: true,
        updatedAt: nowIso,
      },
      {
        id: 'note_studio_bom',
        title: 'Workshop Hardware List',
        content:
          '- [x] 4x Mineral wool acoustic panels (60x120cm)\n- [ ] M6 hex bolts + neoprene washers\n- [ ] Velcro cable ties (pack of 50)\n- [ ] 2700K bias LED strip behind monitor',
        color: 'emerald',
        pinned: false,
        updatedAt: nowIso,
      },
      {
        id: 'note_reading_queue',
        title: 'Deep Work Scratchpad',
        content:
          '- Keep active goals capped at 3 per quarter.\n- Break any task over 90 minutes into nested sub-tasks before dragging to the calendar.\n- Export encrypted-at-rest local JSON backup every Friday.',
        color: 'sky',
        pinned: false,
        updatedAt: nowIso,
      },
    ],
    personalization: {
      motto: 'Protect your clean hours. Execute what matters most.',
      accentColor: 'blue',
      coverImageId: null,
      showCoverBanner: false,
    },
  };
}
