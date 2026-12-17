import React, { useMemo, useRef, useState } from 'react';
import {
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  GripVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDurationCompact,
  getTaskDisplayForDate,
} from '../core/cleanTime';
import { ACCENT_COLORS, ACCENT_COLOR_LIST } from '../core/colors';
import { generateId } from '../core/security';
import { flattenGoalTree, getDescendantTaskIds } from '../core/treeUtils';
import type {
  AccentColor,
  Goal,
  PriorityLevel,
  TaskItem,
} from '../core/types';
import { TaskModal } from './TaskModal';

interface GoalsTreeViewProps {
  goals: Goal[];
  tasks: TaskItem[];
  selectedDate: string;
  onAddGoal: (goal: Goal) => void;
  onUpdateGoal: (goal: Goal) => void;
  onDeleteGoal: (goalId: string) => void;
  onAddTask: (task: TaskItem) => void;
  onUpdateTask: (task: TaskItem) => void;
  onToggleTask: (taskId: string, dateKey?: string) => void;
  onDeleteTaskCascade: (taskIds: Set<string>) => void;
  onQuickScheduleTask: (task: TaskItem, goal: Goal | null, dateKey?: string) => void;
}

const ROW_HEIGHT = 48;
const OVERSCAN = 10;

export const GoalsTreeView: React.FC<GoalsTreeViewProps> = ({
  goals,
  tasks,
  selectedDate,
  onAddGoal,
  onUpdateGoal,
  onDeleteGoal,
  onAddTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTaskCascade,
  onQuickScheduleTask,
}) => {
  // Collapsed by default: only explicitly expanded goal/task IDs show their children
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(640);
  const [showNewGoalModal, setShowNewGoalModal] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);

  // Inline sub-task composer target: { goalId, parentId }
  const [addingUnder, setAddingUnder] = useState<{
    goalId: string | null;
    parentId: string | null;
    parentLabel: string;
  } | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [useTaskTime, setUseTaskTime] = useState(false);
  const [newTaskMinutes, setNewTaskMinutes] = useState(45);

  // Inline opt-in time editor for existing goal or task rows
  const [editingTime, setEditingTime] = useState<{
    kind: 'goal' | 'task';
    id: string;
    minutes: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => setViewportHeight(el.clientHeight || 640);
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const collapsedIds = useMemo(() => {
    const next = new Set<string>();
    for (const g of goals) {
      if (!expandedIds.has(g.id)) next.add(g.id);
    }
    for (const t of tasks) {
      if (!expandedIds.has(t.id)) next.add(t.id);
    }
    return next;
  }, [goals, tasks, expandedIds]);

  const rows = useMemo(
    () =>
      flattenGoalTree(goals, tasks, collapsedIds, searchQuery, selectedDate, {
        includeStandalone: false,
      }),
    [goals, tasks, collapsedIds, searchQuery, selectedDate]
  );

  const goalTasksCount = useMemo(
    () => tasks.filter((t) => t.goalId !== null).length,
    [tasks]
  );

  const totalHeight = rows.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(rows.length, startIndex + visibleCount);
  const visibleRows = rows.slice(startIndex, endIndex);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmitSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingUnder) return;
    const trimmed = newTaskTitle.trim();
    if (!trimmed) return;

    const siblingCount = tasks.filter(
      (t) => t.goalId === addingUnder.goalId && t.parentId === addingUnder.parentId
    ).length;

    onAddTask({
      id: generateId('tsk'),
      goalId: addingUnder.goalId,
      parentId: addingUnder.parentId,
      title: trimmed,
      estimatedMinutes: useTaskTime
        ? Math.max(5, Math.min(1440, Math.round(newTaskMinutes || 30)))
        : null,
      completed: false,
      order: siblingCount,
      createdAt: new Date().toISOString(),
    });

    // Expand immediate parent so newly created child is visible
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (addingUnder.goalId) next.add(addingUnder.goalId);
      if (addingUnder.parentId) next.add(addingUnder.parentId);
      return next;
    });

    setNewTaskTitle('');
    setUseTaskTime(false);
    setNewTaskMinutes(45);
    setAddingUnder(null);
  };

  const commitInlineTime = (
    target: { kind: 'goal'; goal: Goal } | { kind: 'task'; task: TaskItem },
    nextMinutes: number | null
  ) => {
    if (target.kind === 'goal') {
      const clamped =
        nextMinutes === null
          ? null
          : Math.max(5, Math.min(60000, Math.round(nextMinutes)));
      onUpdateGoal({
        ...target.goal,
        estimatedMinutes: clamped,
      });
    } else {
      const clamped =
        nextMinutes === null
          ? null
          : Math.max(5, Math.min(1440, Math.round(nextMinutes)));
      onUpdateTask({
        ...target.task,
        estimatedMinutes: clamped,
      });
    }
    setEditingTime(null);
  };

  const activeGoalsCount = goals.filter((g) => !g.archived).length;

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#141416]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#18181b] shrink-0">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Goals
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {activeGoalsCount} active goals ·{' '}
            <span className="font-mono tabular-nums">{goalTasksCount}</span> sub-items
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {expandedIds.size > 0 && (
            <button
              type="button"
              onClick={() => setExpandedIds(new Set())}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
            >
              Collapse all
            </button>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter goals..."
              aria-label="Filter goals"
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-700 rounded-lg w-48 focus:outline-none focus:bg-white dark:focus:bg-zinc-950 focus:border-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowNewGoalModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Goal
          </button>
        </div>
      </div>

      {/* Inline Sub-task Composer Banner when active */}
      {addingUnder && (
        <form
          onSubmit={handleSubmitSubtask}
          className="px-6 py-3 bg-slate-50 dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center gap-3 shrink-0"
        >
          <span className="text-xs text-slate-600 dark:text-zinc-400 whitespace-nowrap">
            Adding under{' '}
            <strong className="text-slate-900 dark:text-zinc-100">
              {addingUnder.parentLabel}
            </strong>
            :
          </span>
          <input
            type="text"
            autoFocus
            maxLength={200}
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="Sub-goal or step title..."
            aria-label="New sub-task title"
            className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
          />
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={useTaskTime}
              onChange={(e) => setUseTaskTime(e.target.checked)}
              className="rounded border-slate-300 dark:border-zinc-700 accent-slate-900 dark:accent-zinc-100"
            />
            <span>Set time</span>
          </label>
          {useTaskTime && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300">
              <input
                type="number"
                min={5}
                max={1440}
                step={5}
                value={newTaskMinutes}
                onChange={(e) => setNewTaskMinutes(Number(e.target.value) || 30)}
                aria-label="Estimated minutes"
                className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
              />
              <span>min</span>
            </label>
          )}
          <button
            type="submit"
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg whitespace-nowrap"
          >
            Add Sub-item
          </button>
          <button
            type="button"
            onClick={() => {
              setAddingUnder(null);
              setUseTaskTime(false);
              setNewTaskMinutes(45);
            }}
            aria-label="Cancel adding sub-task"
            className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* Virtualized Tree Viewport */}
      <div
        ref={containerRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        data-testid="virtualized-goal-tree"
        className="flex-1 overflow-y-auto relative"
      >
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-zinc-200">
              {searchQuery ? 'No matching goals.' : 'No active goals yet.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-sm">
              Create a goal to organize long-term outcomes and nested milestones. Standalone and daily tasks live in the Tasks tab.
            </p>
            {!searchQuery && (
              <button
                type="button"
                onClick={() => setShowNewGoalModal(true)}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
              >
                Create First Goal
              </button>
            )}
          </div>
        ) : (
          <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
            {visibleRows.map((row, idx) => {
              const absoluteIndex = startIndex + idx;
              const topPx = absoluteIndex * ROW_HEIGHT;

              if (row.kind === 'section') {
                return null;
              }

              const style = ACCENT_COLORS[row.goal?.color ?? 'blue'];

              if (row.kind === 'goal') {
                return (
                  <div
                    key={row.rowKey}
                    style={{
                      position: 'absolute',
                      top: `${topPx}px`,
                      left: 0,
                      right: 0,
                      height: `${ROW_HEIGHT}px`,
                    }}
                    className="group flex items-center justify-between gap-3 px-6 bg-slate-50/80 dark:bg-zinc-900/90 border-b border-slate-200 dark:border-zinc-800 hover:bg-slate-100/80 dark:hover:bg-zinc-800/80 transition-colors"
                  >
                    <div
                      onClick={() => {
                        if (row.hasChildren) toggleExpand(row.goal.id);
                      }}
                      className={`flex items-center gap-2.5 min-w-0 flex-1 ${
                        row.hasChildren ? 'cursor-pointer' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (row.hasChildren) toggleExpand(row.goal.id);
                        }}
                        aria-expanded={!row.isCollapsed}
                        aria-label={`Toggle ${row.goal.title}`}
                        className="p-1 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 rounded shrink-0"
                      >
                        {row.hasChildren ? (
                          row.isCollapsed ? (
                            <ChevronRight className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )
                        ) : (
                          <span className="w-4 h-4 inline-block" />
                        )}
                      </button>

                      <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${style.swatch}`} />

                      <div className="min-w-0 flex-1 flex items-baseline gap-2.5">
                        <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {row.goal.title}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-zinc-400 whitespace-nowrap hidden sm:inline">
                          Due <span className="font-mono tabular-nums">{row.goal.targetDate}</span> ·{' '}
                          <span className="capitalize">{row.goal.priority}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {/* Automatic parent progress rollup */}
                      <div className="flex items-center gap-2 w-36">
                        <div className="flex-1 h-1.5 bg-slate-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${style.progressFill} transition-transform`}
                            style={{ width: `${row.progress.percent}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-zinc-300 w-9 text-right">
                          {row.progress.percent}%
                        </span>
                      </div>

                      {editingTime?.kind === 'goal' && editingTime.id === row.goal.id ? (
                        <div className="hidden md:flex items-center gap-1">
                          <input
                            type="number"
                            min={5}
                            max={60000}
                            step={5}
                            autoFocus
                            value={editingTime.minutes}
                            onChange={(e) =>
                              setEditingTime({
                                kind: 'goal',
                                id: row.goal.id,
                                minutes: Number(e.target.value) || 0,
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitInlineTime(
                                  { kind: 'goal', goal: row.goal },
                                  editingTime.minutes > 0 ? editingTime.minutes : null
                                );
                              } else if (e.key === 'Escape') {
                                setEditingTime(null);
                              }
                            }}
                            aria-label={`Time estimate in minutes for ${row.goal.title}`}
                            className="w-16 px-1.5 py-0.5 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              commitInlineTime(
                                { kind: 'goal', goal: row.goal },
                                editingTime.minutes > 0 ? editingTime.minutes : null
                              )
                            }
                            title="Save time estimate"
                            aria-label="Save time estimate"
                            className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              commitInlineTime({ kind: 'goal', goal: row.goal }, null)
                            }
                            title="Clear time estimate"
                            aria-label="Clear time estimate"
                            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : row.progress.totalMinutes > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingTime({
                              kind: 'goal',
                              id: row.goal.id,
                              minutes:
                                row.goal.estimatedMinutes && row.goal.estimatedMinutes > 0
                                  ? row.goal.estimatedMinutes
                                  : row.progress.totalMinutes,
                            })
                          }
                          title={
                            row.goal.estimatedMinutes &&
                            row.progress.totalMinutes === row.goal.estimatedMinutes
                              ? 'Edit or clear goal time'
                              : 'Rolled-up time (click to set goal target)'
                          }
                          className="hidden md:inline-flex items-center justify-end text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 min-w-[3.5rem] px-1.5 py-0.5 rounded hover:bg-slate-200/60 dark:hover:bg-zinc-800"
                        >
                          {formatDurationCompact(row.progress.totalMinutes)}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingTime({
                              kind: 'goal',
                              id: row.goal.id,
                              minutes: 60,
                            })
                          }
                          title="Set optional time for this goal"
                          aria-label={`Set time for ${row.goal.title}`}
                          className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200 opacity-0 group-hover:opacity-100 focus:opacity-100 rounded hover:bg-slate-200/60 dark:hover:bg-zinc-800 transition-opacity"
                        >
                          <Clock className="w-3 h-3" />
                        </button>
                      )}

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setAddingUnder({
                              goalId: row.goal.id,
                              parentId: null,
                              parentLabel: row.goal.title,
                            })
                          }
                          aria-label={`Add sub-item to ${row.goal.title}`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 border border-transparent hover:border-slate-200 dark:hover:border-zinc-700 rounded-md whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Sub-item
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteGoal(row.goal.id)}
                          aria-label={`Delete goal ${row.goal.title}`}
                          className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              // Nested Goal Sub-item Row
              const indentPx = Math.min(row.depth * 24, 240);
              const resolvedTask = getTaskDisplayForDate(row.task, selectedDate);
              const isChecked = row.hasChildren
                ? row.progress.percent === 100
                : resolvedTask.completed;

              return (
                <div
                  key={row.rowKey}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      'application/x-meridian-task',
                      JSON.stringify({
                        taskId: row.task.id,
                        goalId: row.goal?.id ?? null,
                        title: resolvedTask.title,
                        estimatedMinutes: resolvedTask.estimatedMinutes ?? 60,
                        color: row.goal?.color ?? 'blue',
                      })
                    );
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  style={{
                    position: 'absolute',
                    top: `${topPx}px`,
                    left: 0,
                    right: 0,
                    height: `${ROW_HEIGHT}px`,
                    paddingLeft: `${24 + indentPx}px`,
                  }}
                  className="flex items-center justify-between gap-3 pr-6 bg-white dark:bg-[#141416] border-b border-slate-100 dark:border-zinc-800/80 hover:bg-slate-50/90 dark:hover:bg-zinc-900/70 transition-colors group"
                >
                  <div
                    onClick={() => {
                      if (row.hasChildren) toggleExpand(row.task.id);
                    }}
                    className={`flex items-center gap-2 min-w-0 flex-1 ${
                      row.hasChildren ? 'cursor-pointer' : ''
                    }`}
                  >
                    <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-zinc-600 group-hover:text-slate-500 dark:group-hover:text-zinc-400 shrink-0 cursor-grab" />

                    {row.hasChildren ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpand(row.task.id);
                        }}
                        aria-expanded={!row.isCollapsed}
                        aria-label={`Toggle sub-items of ${resolvedTask.title}`}
                        className="p-0.5 text-slate-400 dark:text-zinc-500 hover:text-slate-800 dark:hover:text-zinc-200 rounded shrink-0"
                      >
                        {row.isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    ) : (
                      <span className="w-4 shrink-0" />
                    )}

                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isChecked}
                      aria-label={`Mark "${resolvedTask.title}" complete`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleTask(row.task.id, selectedDate);
                      }}
                      className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 transition-colors ${
                        isChecked
                          ? `${style.swatch} border-transparent text-white`
                          : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 hover:border-slate-500 dark:hover:border-zinc-400'
                      }`}
                    >
                      {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>

                    <span
                      className={`text-sm truncate ${
                        isChecked
                          ? 'line-through text-slate-400 dark:text-zinc-500'
                          : 'text-slate-800 dark:text-zinc-200'
                      }`}
                    >
                      {resolvedTask.title}
                    </span>

                    {row.depth > 1 && (
                      <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500 shrink-0 hidden xl:inline">
                        L{row.depth}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {row.hasChildren && (
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        {row.progress.completedCount}/{row.progress.totalCount} ·{' '}
                        {row.progress.percent}%
                      </span>
                    )}

                    {editingTime?.kind === 'task' && editingTime.id === row.task.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={5}
                          max={1440}
                          step={5}
                          autoFocus
                          value={editingTime.minutes}
                          onChange={(e) =>
                            setEditingTime({
                              kind: 'task',
                              id: row.task.id,
                              minutes: Number(e.target.value) || 0,
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitInlineTime(
                                { kind: 'task', task: row.task },
                                editingTime.minutes > 0 ? editingTime.minutes : null
                              );
                            } else if (e.key === 'Escape') {
                              setEditingTime(null);
                            }
                          }}
                          aria-label={`Time estimate in minutes for ${row.task.title}`}
                          className="w-16 px-1.5 py-0.5 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            commitInlineTime(
                              { kind: 'task', task: row.task },
                              editingTime.minutes > 0 ? editingTime.minutes : null
                            )
                          }
                          title="Save time estimate"
                          aria-label="Save time estimate"
                          className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitInlineTime({ kind: 'task', task: row.task }, null)
                          }
                          title="Clear time estimate"
                          aria-label="Clear time estimate"
                          className="p-1 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      (() => {
                        const displayMinutes = row.hasChildren
                          ? row.progress.totalMinutes
                          : resolvedTask.estimatedMinutes ?? 0;
                        if (displayMinutes > 0) {
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingTime({
                                  kind: 'task',
                                  id: row.task.id,
                                  minutes:
                                    row.task.estimatedMinutes && row.task.estimatedMinutes > 0
                                      ? row.task.estimatedMinutes
                                      : displayMinutes,
                                })
                              }
                              title="Edit or clear time estimate"
                              className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 px-1.5 py-0.5 rounded hover:bg-slate-200/60 dark:hover:bg-zinc-800 text-right"
                            >
                              {formatDurationCompact(displayMinutes)}
                            </button>
                          );
                        }
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingTime({
                                kind: 'task',
                                id: row.task.id,
                                minutes: 30,
                              })
                            }
                            title="Set optional time"
                            aria-label={`Set time for ${resolvedTask.title}`}
                            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200 opacity-0 group-hover:opacity-100 focus:opacity-100 rounded hover:bg-slate-200/60 dark:hover:bg-zinc-800 transition-opacity"
                          >
                            <Clock className="w-3.5 h-3.5" />
                          </button>
                        );
                      })()
                    )}

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onQuickScheduleTask(row.task, row.goal, selectedDate)}
                        aria-label={`Schedule "${resolvedTask.title}" on calendar`}
                        title="Schedule on calendar"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-600 dark:text-zinc-300 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md whitespace-nowrap"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span className="hidden md:inline">Schedule</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setEditingTask(row.task)}
                        aria-label={`Edit "${row.task.title}"`}
                        title="Edit sub-item"
                        className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/60 dark:hover:bg-zinc-800 rounded-md"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setAddingUnder({
                            goalId: row.goal?.id ?? null,
                            parentId: row.task.id,
                            parentLabel: row.task.title,
                          })
                        }
                        aria-label={`Add nested sub-item under "${row.task.title}"`}
                        title="Add nested sub-item"
                        className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/60 dark:hover:bg-zinc-800 rounded-md"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onDeleteTaskCascade(getDescendantTaskIds(row.task.id, tasks))
                        }
                        aria-label={`Delete "${row.task.title}"`}
                        className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-md"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* New Goal Modal */}
      {showNewGoalModal && (
        <NewGoalModal
          onClose={() => setShowNewGoalModal(false)}
          onCreate={(g) => {
            onAddGoal(g);
            setShowNewGoalModal(false);
          }}
        />
      )}

      {/* Edit Goal Sub-item Modal */}
      {editingTask && (
        <TaskModal
          goals={goals}
          existingTask={editingTask}
          defaultDate={selectedDate}
          existingTasksCount={tasks.filter((t) => t.parentId === null).length}
          onClose={() => setEditingTask(null)}
          onSave={(saved) => {
            onUpdateTask(saved);
            setEditingTask(null);
          }}
        />
      )}
    </div>
  );
};

interface NewGoalModalProps {
  onClose: () => void;
  onCreate: (goal: Goal) => void;
}

const NewGoalModal: React.FC<NewGoalModalProps> = ({ onClose, onCreate }) => {
  const defaultTarget = new Date(Date.now() + 30 * 86400_000)
    .toISOString()
    .slice(0, 10);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetDate, setTargetDate] = useState(defaultTarget);
  const [priority, setPriority] = useState<PriorityLevel>('high');
  const [color, setColor] = useState<AccentColor>('blue');
  const [useGoalTime, setUseGoalTime] = useState(false);
  const [goalMinutes, setGoalMinutes] = useState(60);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Enter a goal title.');
      return;
    }
    onCreate({
      id: generateId('goal'),
      title: trimmed,
      description: description.trim(),
      targetDate,
      priority,
      color,
      estimatedMinutes: useGoalTime
        ? Math.max(5, Math.min(60000, Math.round(goalMinutes || 60)))
        : null,
      archived: false,
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-goal-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800">
          <h3 id="new-goal-modal-title" className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Create Top-Level Goal
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new goal modal"
            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="goal-title-input"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
            >
              Goal Title
            </label>
            <input
              id="goal-title-input"
              type="text"
              autoFocus
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Launch Client Portal v2"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="goal-desc-input"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
            >
              Outcome Description
            </label>
            <textarea
              id="goal-desc-input"
              rows={2}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does finished look like?"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600 resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="goal-date-input"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                Target Date
              </label>
              <input
                id="goal-date-input"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
              />
            </div>
            <div>
              <label
                htmlFor="goal-priority-select"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                Priority
              </label>
              <select
                id="goal-priority-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 dark:border-zinc-700 rounded-lg bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useGoalTime}
                onChange={(e) => setUseGoalTime(e.target.checked)}
                className="rounded border-slate-300 dark:border-zinc-700 accent-slate-900 dark:accent-zinc-100"
              />
              <span>Set time budget (optional)</span>
            </label>
            {useGoalTime && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={5}
                  max={60000}
                  step={5}
                  value={goalMinutes}
                  onChange={(e) => setGoalMinutes(Number(e.target.value) || 60)}
                  aria-label="Goal time budget in minutes"
                  className="w-24 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
                />
                <span className="text-xs text-slate-500 dark:text-zinc-400">
                  min ({formatDurationCompact(Math.max(5, Math.min(60000, Math.round(goalMinutes || 60))))})
                </span>
              </div>
            )}
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
              Color Tag
            </span>
            <div className="flex items-center gap-2">
              {ACCENT_COLOR_LIST.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Choose ${ACCENT_COLORS[c].label}`}
                  className={`w-7 h-7 rounded-md ${ACCENT_COLORS[c].swatch} ${
                    color === c ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-zinc-100 dark:ring-offset-zinc-900' : 'opacity-80'
                  }`}
                />
              ))}
            </div>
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
              Create Goal
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
