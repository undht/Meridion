import {
  generateId,
  parseTimeToMinutes,
} from './security';
import type {
  AiCommandPayload,
  AiNestedTaskInput,
  CalendarBlock,
  Goal,
  HolidayException,
  QuickNote,
  RoutineBlock,
  TaskItem,
  WorkspaceState,
} from './types';

export interface HistoryState {
  present: WorkspaceState;
  past: Array<{ label: string; state: WorkspaceState }>;
  future: Array<{ label: string; state: WorkspaceState }>;
}

const MAX_HISTORY_DEPTH = 50;

export function createInitialHistory(state: WorkspaceState): HistoryState {
  return {
    present: state,
    past: [],
    future: [],
  };
}

/**
 * Atomic command-pattern transition: records previous state onto the Undo stack
 * and clears Redo stack. Caps history at MAX_HISTORY_DEPTH to keep RAM low.
 */
export function commitStateChange(
  history: HistoryState,
  label: string,
  updater: (prev: WorkspaceState) => WorkspaceState
): HistoryState {
  const next = updater(history.present);
  if (next === history.present) return history;

  const past = [...history.past, { label, state: history.present }];
  if (past.length > MAX_HISTORY_DEPTH) {
    past.splice(0, past.length - MAX_HISTORY_DEPTH);
  }
  return {
    present: next,
    past,
    future: [],
  };
}

export function undoState(history: HistoryState): HistoryState {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  const newPast = history.past.slice(0, -1);
  return {
    present: previous.state,
    past: newPast,
    future: [{ label: previous.label, state: history.present }, ...history.future],
  };
}

export function redoState(history: HistoryState): HistoryState {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  const newFuture = history.future.slice(1);
  return {
    present: next.state,
    past: [...history.past, { label: next.label, state: history.present }],
    future: newFuture,
  };
}

export interface AiDiffSummary {
  summary: string;
  goalsToAdd: Goal[];
  tasksToAdd: TaskItem[];
  blocksToAdd: CalendarBlock[];
  holidaysToAdd: HolidayException[];
  routinesToAdd: RoutineBlock[];
  notesToAdd: QuickNote[];
  totalOperations: number;
}

/**
 * Builds a deterministic, human-readable Diff Preview from a validated AI Command Payload
 * without mutating current state.
 */
export function buildAiCommandDiff(
  current: WorkspaceState,
  payload: AiCommandPayload
): AiDiffSummary {
  const nowIso = new Date().toISOString();
  const goalsToAdd: Goal[] = [];
  const tasksToAdd: TaskItem[] = [];
  const blocksToAdd: CalendarBlock[] = [];
  const holidaysToAdd: HolidayException[] = [];
  const routinesToAdd: RoutineBlock[] = [];
  const notesToAdd: QuickNote[] = [];

  const goalByTitle = new Map<string, Goal>();
  const goalById = new Map<string, Goal>();
  for (const g of current.goals) {
    goalByTitle.set(g.title.trim().toLowerCase(), g);
    goalById.set(g.id, g);
  }

  const pushNestedTasks = (
    items: AiNestedTaskInput[] | undefined,
    goalId: string | null,
    parentId: string | null,
    startOrder = 0,
    extra?: Pick<TaskItem, 'taskKind' | 'dueDate' | 'recurrenceDays' | 'dayVariants'>
  ) => {
    if (!items) return;
    items.forEach((item, idx) => {
      const id = generateId('tsk');
      tasksToAdd.push({
        id,
        goalId,
        parentId,
        title: item.title.trim(),
        estimatedMinutes: item.estimatedMinutes ?? null,
        completed: item.completed ?? false,
        ...(extra ?? {}),
        order: startOrder + idx,
        createdAt: nowIso,
      });
      if (item.subtasks && item.subtasks.length > 0) {
        pushNestedTasks(item.subtasks, goalId, id, 0);
      }
    });
  };

  if (payload.goals) {
    for (const g of payload.goals) {
      const id = generateId('goal');
      const created: Goal = {
        id,
        title: g.title.trim(),
        description: g.description?.trim() ?? '',
        targetDate: g.targetDate,
        color: g.color ?? 'blue',
        priority: g.priority ?? 'medium',
        estimatedMinutes: g.estimatedMinutes ?? null,
        archived: false,
        createdAt: nowIso,
      };
      goalsToAdd.push(created);
      goalByTitle.set(created.title.toLowerCase(), created);
      goalById.set(created.id, created);
      pushNestedTasks(g.tasks, id, null, 0);
    }
  }

  if (payload.tasks) {
    for (const t of payload.tasks) {
      let resolvedGoal: Goal | undefined;
      if (t.goalId) resolvedGoal = goalById.get(t.goalId);
      if (!resolvedGoal && t.goalTitle) {
        resolvedGoal = goalByTitle.get(t.goalTitle.trim().toLowerCase());
      }
      const targetGoalId = resolvedGoal ? resolvedGoal.id : null;

      const existingRootCount =
        current.tasks.filter(
          (x) => x.goalId === targetGoalId && x.parentId === null
        ).length +
        tasksToAdd.filter(
          (x) => x.goalId === targetGoalId && x.parentId === null
        ).length;

      pushNestedTasks(
        [
          {
            title: t.title,
            estimatedMinutes: t.estimatedMinutes ?? null,
            subtasks: t.subtasks,
          },
        ],
        targetGoalId,
        null,
        existingRootCount,
        {
          taskKind: t.taskKind ?? 'once',
          dueDate: t.dueDate ?? null,
          recurrenceDays: t.recurrenceDays ?? null,
          dayVariants: t.dayVariants ?? null,
        }
      );
    }
  }

  if (payload.blocks) {
    for (const b of payload.blocks) {
      const startMinute = Math.max(0, Math.min(1425, parseTimeToMinutes(b.startTime)));
      const endMinute = Math.max(
        startMinute + 15,
        Math.min(1440, parseTimeToMinutes(b.endTime))
      );
      let linkedGoal: Goal | undefined;
      if (b.goalId) linkedGoal = goalById.get(b.goalId);
      if (!linkedGoal && b.goalTitle) {
        linkedGoal = goalByTitle.get(b.goalTitle.trim().toLowerCase());
      }
      blocksToAdd.push({
        id: generateId('blk'),
        title: b.title.trim(),
        date: b.date,
        startMinute,
        endMinute,
        goalId: linkedGoal?.id ?? null,
        taskId: null,
        color: b.color ?? linkedGoal?.color ?? 'blue',
        plannedDate: b.date,
        plannedStartMinute: startMinute,
        plannedEndMinute: endMinute,
        status: 'planned',
      });
    }
  }

  if (payload.holidays) {
    for (const h of payload.holidays) {
      const endDate = h.endDate && h.endDate >= h.startDate ? h.endDate : h.startDate;
      holidaysToAdd.push({
        id: generateId('hol'),
        label: h.label.trim(),
        startDate: h.startDate,
        endDate,
      });
    }
  }

  if (payload.routines) {
    for (const r of payload.routines) {
      const startMinute = parseTimeToMinutes(r.startTime);
      const endMinute = parseTimeToMinutes(r.endTime);
      routinesToAdd.push({
        id: generateId('rtn'),
        label: r.label.trim(),
        daysOfWeek: Array.from(new Set(r.daysOfWeek)).sort((a, b) => a - b),
        startMinute,
        endMinute: endMinute === 0 ? 1440 : endMinute,
        enabled: true,
      });
    }
  }

  if (payload.notes) {
    for (const n of payload.notes) {
      notesToAdd.push({
        id: generateId('note'),
        title: n.title.trim(),
        content: n.content,
        color: n.color ?? 'white',
        pinned: n.pinned ?? false,
        updatedAt: nowIso,
      });
    }
  }

  const totalOperations =
    goalsToAdd.length +
    tasksToAdd.length +
    blocksToAdd.length +
    holidaysToAdd.length +
    routinesToAdd.length +
    notesToAdd.length;

  return {
    summary:
      payload.summary?.trim() ||
      `Apply ${totalOperations} operation${totalOperations === 1 ? '' : 's'} to workspace`,
    goalsToAdd,
    tasksToAdd,
    blocksToAdd,
    holidaysToAdd,
    routinesToAdd,
    notesToAdd,
    totalOperations,
  };
}

export function applyAiCommandDiff(
  current: WorkspaceState,
  diff: AiDiffSummary
): WorkspaceState {
  if (diff.totalOperations === 0) return current;
  return {
    ...current,
    goals: [...current.goals, ...diff.goalsToAdd],
    tasks: [...current.tasks, ...diff.tasksToAdd],
    blocks: [...current.blocks, ...diff.blocksToAdd],
    holidays: [...current.holidays, ...diff.holidaysToAdd],
    routines: [...current.routines, ...diff.routinesToAdd],
    notes: [...diff.notesToAdd, ...current.notes],
  };
}

export interface BackupDiffSummary {
  goals: { current: number; incoming: number };
  tasks: { current: number; incoming: number };
  blocks: { current: number; incoming: number };
  routines: { current: number; incoming: number };
  holidays: { current: number; incoming: number };
  notes: { current: number; incoming: number };
  sessionLogs: { current: number; incoming: number };
  imagesIncoming: number;
  exportedAt: string;
}

export function computeBackupDiff(
  current: WorkspaceState,
  incoming: WorkspaceState,
  exportedAt: string,
  imagesCount: number
): BackupDiffSummary {
  return {
    goals: { current: current.goals.length, incoming: incoming.goals.length },
    tasks: { current: current.tasks.length, incoming: incoming.tasks.length },
    blocks: { current: current.blocks.length, incoming: incoming.blocks.length },
    routines: { current: current.routines.length, incoming: incoming.routines.length },
    holidays: { current: current.holidays.length, incoming: incoming.holidays.length },
    notes: { current: current.notes.length, incoming: incoming.notes.length },
    sessionLogs: {
      current: current.sessionLogs.length,
      incoming: incoming.sessionLogs.length,
    },
    imagesIncoming: imagesCount,
    exportedAt,
  };
}
