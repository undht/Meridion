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
      kind: 'goal';
      rowKey: string;
      depth: number;
      goal: Goal;
      progress: ProgressRollup;
      hasChildren: boolean;
      directChildCount: number;
      isCollapsed: boolean;
    }
  | {
      kind: 'task';
      rowKey: string;
      depth: number;
      goal: Goal;
      task: TaskItem;
      progress: ProgressRollup;
      hasChildren: boolean;
      directChildCount: number;
      isCollapsed: boolean;
    };

/**
 * Builds parent -> sorted children adjacency index in O(N),
 * separating goal-linked root tasks from standalone root tasks.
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
      if (t.goalId !== null) {
        const list = byGoalRoot.get(t.goalId) ?? [];
        list.push(t);
        byGoalRoot.set(t.goalId, list);
      } else {
        standaloneRoots.push(t);
      }
    } else {
      const list = byParentId.get(t.parentId) ?? [];
      list.push(t);
      byParentId.set(t.parentId, list);
    }
  }

  for (const list of byGoalRoot.values()) {
    list.sort((a, b) => a.order - b.order);
  }
  standaloneRoots.sort((a, b) => a.order - b.order);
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
  dateKey?: string
): {
  goalRollups: Map<string, ProgressRollup>;
  taskRollups: Map<string, ProgressRollup>;
} {
  const { byGoalRoot, byParentId, byId } = indexTasksByParent(tasks);
  const taskRollups = new Map<string, ProgressRollup>();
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
    let rollup: ProgressRollup;

    if (children.length === 0) {
      const resolved = dateKey ? getTaskDisplayForDate(task, dateKey) : null;
      const isDone = resolved ? resolved.completed : task.completed;
      const est = Math.max(
        0,
        (resolved ? resolved.estimatedMinutes : task.estimatedMinutes) ?? 0
      );
      rollup = {
        completedCount: isDone ? 1 : 0,
        totalCount: 1,
        completedMinutes: isDone ? est : 0,
        totalMinutes: est,
        percent: isDone ? 100 : 0,
      };
    } else {
      let completedCount = 0;
      let totalCount = 0;
      let completedMinutes = 0;
      let totalMinutes = 0;

      for (const child of children) {
        const cr = computeTask(child.id);
        completedCount += cr.completedCount;
        totalCount += cr.totalCount;
        completedMinutes += cr.completedMinutes;
        totalMinutes += cr.totalMinutes;
      }

      const percent =
        totalMinutes > 0
          ? Math.round((completedMinutes / totalMinutes) * 100)
          : totalCount > 0
          ? Math.round((completedCount / totalCount) * 100)
          : 0;

      rollup = {
        completedCount,
        totalCount,
        completedMinutes,
        totalMinutes,
        percent,
      };
    }

    visiting.delete(taskId);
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

    for (const r of roots) {
      const rr = computeTask(r.id);
      completedCount += rr.completedCount;
      totalCount += rr.totalCount;
      completedMinutes += rr.completedMinutes;
      totalMinutes += rr.totalMinutes;
    }

    const percent =
      totalMinutes > 0
        ? Math.round((completedMinutes / totalMinutes) * 100)
        : totalCount > 0
        ? Math.round((completedCount / totalCount) * 100)
        : 0;

    goalRollups.set(goal.id, {
      completedCount,
      totalCount,
      completedMinutes,
      totalMinutes,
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
  toggleIds: ReadonlySet<string>,
  searchQuery = '',
  mode: 'collapsed' | 'expanded' = 'collapsed'
): FlatTreeRow[] {
  const { byGoalRoot, byParentId } = indexTasksByParent(tasks);
  const { goalRollups, taskRollups } = computeAllProgressRollups(goals, tasks);
  const q = searchQuery.trim().toLowerCase();

  // If searching, determine which task/goal IDs match or have matching descendants
  const visibleTaskIds = new Set<string>();
  const visibleGoalIds = new Set<string>();

  if (q) {
    const checkTask = (task: TaskItem): boolean => {
      const children = byParentId.get(task.id) ?? [];
      let anyChild = false;
      for (const c of children) {
        if (checkTask(c)) anyChild = true;
      }
      const selfMatches = task.title.toLowerCase().includes(q);
      if (selfMatches || anyChild) {
        visibleTaskIds.add(task.id);
        return true;
      }
      return false;
    };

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

  const isNodeCollapsed = (id: string, hasChildren: boolean): boolean => {
    if (!hasChildren || q) return false;
    return mode === 'expanded' ? !toggleIds.has(id) : toggleIds.has(id);
  };

  const walkTask = (goal: Goal, task: TaskItem, depth: number) => {
    if (visited.has(task.id)) return;
    visited.add(task.id);

    const children = byParentId.get(task.id) ?? [];
    const filteredChildren = q
      ? children.filter((c) => visibleTaskIds.has(c.id))
      : children;
    const isCollapsed = isNodeCollapsed(task.id, children.length > 0);
    const est = Math.max(0, task.estimatedMinutes ?? 0);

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
        totalMinutes: est,
        percent: 0,
      },
      hasChildren: children.length > 0,
      directChildCount: children.length,
      isCollapsed,
    });

    if (!isCollapsed) {
      for (const child of filteredChildren) {
        walkTask(goal, child, depth + 1);
      }
    }
  };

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
    const isCollapsed = isNodeCollapsed(goal.id, roots.length > 0);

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
      directChildCount: roots.length,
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
