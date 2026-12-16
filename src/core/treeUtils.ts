import { getTaskDisplayForDate } from './cleanTime';
import type { Goal, TaskItem } from './types';

export interface ProgressRollup {
  completedCount: number;
  totalCount: number;
  completedMinutes: number;
  totalMinutes: number;
  percent: number;
}

export type FlatTreeRow =
  | {
      kind: 'section';
      rowKey: string;
      title: string;
      count: number;
    }
  | {
      kind: 'goal';
      rowKey: string;
      depth: number;
      goal: Goal;
      progress: ProgressRollup;
      hasChildren: boolean;
      isCollapsed: boolean;
    }
  | {
      kind: 'task';
      rowKey: string;
      depth: number;
      goal: Goal | null;
      task: TaskItem;
      progress: ProgressRollup;
      hasChildren: boolean;
      isCollapsed: boolean;
    };

/**
 * Builds parent -> sorted children adjacency index in O(N).
 */
export function indexTasksByParent(tasks: TaskItem[]): {
  byGoalRoot: Map<string, TaskItem[]>;
  standaloneRoots: TaskItem[];
  byParentId: Map<string, TaskItem[]>;
  byId: Map<string, TaskItem>;
} {
  const byGoalRoot = new Map<string, TaskItem[]>();
  const standaloneRoots: TaskItem[] = [];
  const byParentId = new Map<string, TaskItem[]>();
  const byId = new Map<string, TaskItem>();

  for (const t of tasks) {
    byId.set(t.id, t);
    if (t.parentId === null) {
      if (t.goalId === null) {
        standaloneRoots.push(t);
      } else {
        const list = byGoalRoot.get(t.goalId) ?? [];
        list.push(t);
        byGoalRoot.set(t.goalId, list);
      }
    } else {
      const list = byParentId.get(t.parentId) ?? [];
      list.push(t);
      byParentId.set(t.parentId, list);
    }
  }

  standaloneRoots.sort((a, b) => a.order - b.order);
  for (const list of byGoalRoot.values()) {
    list.sort((a, b) => a.order - b.order);
  }
  for (const list of byParentId.values()) {
    list.sort((a, b) => a.order - b.order);
  }

  return { byGoalRoot, standaloneRoots, byParentId, byId };
}

/**
 * Computes recursive progress rollups for every task and goal in a single O(N) memoized pass.
 * Leaf tasks contribute their own completion state; parent tasks aggregate their subtree
 * (falling back to their own state if they have no children).
 */
export function computeAllProgressRollups(
  goals: Goal[],
  tasks: TaskItem[],
  referenceDateKey?: string
): {
  goalRollups: Map<string, ProgressRollup>;
  taskRollups: Map<string, ProgressRollup>;
} {
  const { byGoalRoot, byParentId, byId } = indexTasksByParent(tasks);
  const taskRollups = new Map<string, ProgressRollup>();
  const taskAllTimed = new Map<string, boolean>();
  const visiting = new Set<string>();

  const computeTask = (taskId: string): ProgressRollup => {
    const cached = taskRollups.get(taskId);
    if (cached) return cached;

    const task = byId.get(taskId);
    if (!task || visiting.has(taskId)) {
      return {
        completedCount: 0,
        totalCount: 0,
        completedMinutes: 0,
        totalMinutes: 0,
        percent: 0,
      };
    }

    visiting.add(taskId);
    const children = byParentId.get(taskId) ?? [];
    const resolved = referenceDateKey
      ? getTaskDisplayForDate(task, referenceDateKey)
      : {
          title: task.title,
          estimatedMinutes: task.estimatedMinutes ?? null,
          completed: task.completed,
        };
    const selfMinutes =
      typeof resolved.estimatedMinutes === 'number' && resolved.estimatedMinutes > 0
        ? resolved.estimatedMinutes
        : 0;
    let rollup: ProgressRollup;
    let isAllTimed = false;

    if (children.length === 0) {
      isAllTimed = selfMinutes > 0;
      rollup = {
        completedCount: resolved.completed ? 1 : 0,
        totalCount: 1,
        completedMinutes: resolved.completed ? selfMinutes : 0,
        totalMinutes: selfMinutes,
        percent: resolved.completed ? 100 : 0,
      };
    } else {
      let completedCount = 0;
      let totalCount = 0;
      let completedMinutes = 0;
      let totalMinutes = 0;
      let childrenAllTimed = true;

      for (const child of children) {
        const cr = computeTask(child.id);
        completedCount += cr.completedCount;
        totalCount += cr.totalCount;
        completedMinutes += cr.completedMinutes;
        totalMinutes += cr.totalMinutes;
        if (!taskAllTimed.get(child.id)) {
          childrenAllTimed = false;
        }
      }

      const effectiveTotalMinutes = totalMinutes > 0 ? totalMinutes : selfMinutes;
      const effectiveCompletedMinutes =
        totalMinutes > 0
          ? completedMinutes
          : selfMinutes > 0 && totalCount > 0
          ? Math.round((selfMinutes * completedCount) / totalCount)
          : 0;

      const percent =
        childrenAllTimed && totalMinutes > 0
          ? Math.round((completedMinutes / totalMinutes) * 100)
          : totalCount > 0
          ? Math.round((completedCount / totalCount) * 100)
          : 0;

      isAllTimed = (childrenAllTimed && totalMinutes > 0) || selfMinutes > 0;

      rollup = {
        completedCount,
        totalCount,
        completedMinutes: effectiveCompletedMinutes,
        totalMinutes: effectiveTotalMinutes,
        percent,
      };
    }

    visiting.delete(taskId);
    taskAllTimed.set(taskId, isAllTimed);
    taskRollups.set(taskId, rollup);
    return rollup;
  };

  for (const t of tasks) {
    computeTask(t.id);
  }

  const goalRollups = new Map<string, ProgressRollup>();
  for (const goal of goals) {
    const roots = byGoalRoot.get(goal.id) ?? [];
    let completedCount = 0;
    let totalCount = 0;
    let completedMinutes = 0;
    let totalMinutes = 0;
    let rootsAllTimed = roots.length > 0;

    for (const r of roots) {
      const rr = computeTask(r.id);
      completedCount += rr.completedCount;
      totalCount += rr.totalCount;
      completedMinutes += rr.completedMinutes;
      totalMinutes += rr.totalMinutes;
      if (!taskAllTimed.get(r.id)) {
        rootsAllTimed = false;
      }
    }

    const goalMinutes =
      typeof goal.estimatedMinutes === 'number' && goal.estimatedMinutes > 0
        ? goal.estimatedMinutes
        : 0;
    const effectiveTotalMinutes = totalMinutes > 0 ? totalMinutes : goalMinutes;
    const effectiveCompletedMinutes =
      totalMinutes > 0
        ? completedMinutes
        : goalMinutes > 0 && totalCount > 0
        ? Math.round((goalMinutes * completedCount) / totalCount)
        : 0;

    const percent =
      rootsAllTimed && totalMinutes > 0
        ? Math.round((completedMinutes / totalMinutes) * 100)
        : totalCount > 0
        ? Math.round((completedCount / totalCount) * 100)
        : 0;

    goalRollups.set(goal.id, {
      completedCount,
      totalCount,
      completedMinutes: effectiveCompletedMinutes,
      totalMinutes: effectiveTotalMinutes,
      percent,
    });
  }

  return { goalRollups, taskRollups };
}

/**
 * Produces a flat visible row array suitable for fixed-row-height virtualization
 * so 1,000+ deeply nested subtasks render at 60fps with minimal DOM nodes.
 */
export function flattenGoalTree(
  goals: Goal[],
  tasks: TaskItem[],
  collapsedIds: ReadonlySet<string>,
  searchQuery = '',
  referenceDateKey?: string,
  options?: { includeStandalone?: boolean }
): FlatTreeRow[] {
  const includeStandalone = options?.includeStandalone ?? true;
  const { byGoalRoot, standaloneRoots, byParentId } = indexTasksByParent(tasks);
  const { goalRollups, taskRollups } = computeAllProgressRollups(
    goals,
    tasks,
    referenceDateKey
  );
  const q = searchQuery.trim().toLowerCase();

  // If searching, determine which task/goal IDs match or have matching descendants
  const visibleTaskIds = new Set<string>();
  const visibleGoalIds = new Set<string>();

  const checkTask = (task: TaskItem): boolean => {
    const children = byParentId.get(task.id) ?? [];
    let anyChild = false;
    for (const c of children) {
      if (checkTask(c)) anyChild = true;
    }
    const variantMatches =
      task.dayVariants != null &&
      Object.values(task.dayVariants).some(
        (v) => v?.title && v.title.toLowerCase().includes(q)
      );
    const selfMatches =
      task.title.toLowerCase().includes(q) || variantMatches;
    if (selfMatches || anyChild) {
      visibleTaskIds.add(task.id);
      return true;
    }
    return false;
  };

  if (q) {
    if (includeStandalone) {
      for (const r of standaloneRoots) {
        checkTask(r);
      }
    }

    for (const g of goals) {
      if (g.archived) continue;
      const roots = byGoalRoot.get(g.id) ?? [];
      let anyTask = false;
      for (const r of roots) {
        if (checkTask(r)) anyTask = true;
      }
      const goalMatches =
        g.title.toLowerCase().includes(q) || g.description.toLowerCase().includes(q);
      if (goalMatches || anyTask) {
        visibleGoalIds.add(g.id);
      }
    }
  }

  const rows: FlatTreeRow[] = [];
  const visited = new Set<string>();

  const walkTask = (goal: Goal | null, task: TaskItem, depth: number) => {
    if (visited.has(task.id)) return;
    visited.add(task.id);

    const children = byParentId.get(task.id) ?? [];
    const filteredChildren = q
      ? children.filter((c) => visibleTaskIds.has(c.id))
      : children;
    const isCollapsed = !q && collapsedIds.has(task.id);

    rows.push({
      kind: 'task',
      rowKey: `task:${task.id}`,
      depth,
      goal,
      task,
      progress: taskRollups.get(task.id) ?? {
        completedCount: 0,
        totalCount: 1,
        completedMinutes: 0,
        totalMinutes: task.estimatedMinutes ?? 0,
        percent: 0,
      },
      hasChildren: children.length > 0,
      isCollapsed,
    });

    if (!isCollapsed) {
      for (const child of filteredChildren) {
        walkTask(goal, child, depth + 1);
      }
    }
  };

  const visibleStandaloneRoots = includeStandalone
    ? q
      ? standaloneRoots.filter((r) => visibleTaskIds.has(r.id))
      : standaloneRoots
    : [];

  if (visibleStandaloneRoots.length > 0) {
    rows.push({
      kind: 'section',
      rowKey: 'section:standalone',
      title: 'Standalone & Routine Tasks',
      count: visibleStandaloneRoots.length,
    });
    for (const rootTask of visibleStandaloneRoots) {
      walkTask(null, rootTask, 0);
    }
  }

  for (const goal of goals) {
    if (goal.archived) continue;
    if (q && !visibleGoalIds.has(goal.id)) continue;

    const roots = byGoalRoot.get(goal.id) ?? [];
    const goalMatchesDirectly =
      !q ||
      goal.title.toLowerCase().includes(q) ||
      goal.description.toLowerCase().includes(q);
    const filteredRoots =
      q && !goalMatchesDirectly
        ? roots.filter((r) => visibleTaskIds.has(r.id))
        : roots;
    const isCollapsed = !q && collapsedIds.has(goal.id);

    rows.push({
      kind: 'goal',
      rowKey: `goal:${goal.id}`,
      depth: 0,
      goal,
      progress: goalRollups.get(goal.id) ?? {
        completedCount: 0,
        totalCount: 0,
        completedMinutes: 0,
        totalMinutes: 0,
        percent: 0,
      },
      hasChildren: roots.length > 0,
      isCollapsed,
    });

    if (!isCollapsed) {
      for (const rootTask of filteredRoots) {
        walkTask(goal, rootTask, 1);
      }
    }
  }

  return rows;
}

export function getDescendantTaskIds(taskId: string, tasks: TaskItem[]): Set<string> {
  const { byParentId } = indexTasksByParent(tasks);
  const result = new Set<string>();
  const stack = [taskId];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (result.has(curr)) continue;
    result.add(curr);
    const children = byParentId.get(curr) ?? [];
    for (const c of children) {
      stack.push(c.id);
    }
  }
  return result;
}
