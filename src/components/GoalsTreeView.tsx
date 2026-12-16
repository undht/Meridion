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
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDateKey,
  formatDurationCompact,
  getTaskDisplayForDate,
} from '../core/cleanTime';
import { ACCENT_COLORS, ACCENT_COLOR_LIST } from '../core/colors';
import { generateId } from '../core/security';
import { flattenGoalTree, getDescendantTaskIds } from '../core/treeUtils';
import type {
  AccentColor,
  DayOfWeekKey,
  Goal,
  PriorityLevel,
  TaskDayVariant,
  TaskItem,
} from '../core/types';

interface GoalsTreeViewProps {
  goals: Goal[];
  tasks: TaskItem[];
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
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
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatRecurrenceSummary(days: number[] | null | undefined): string {
  if (!days || days.length === 0 || days.length === 7) return 'Every day';
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join(',') === '1,2,3,4,5') return 'Weekdays';
  if (sorted.join(',') === '0,6') return 'Weekends';
  return sorted.map((d) => DAY_LABELS[d]).join(', ');
}

export const GoalsTreeView: React.FC<GoalsTreeViewProps> = ({
  goals,
  tasks,
  selectedDate,
  onSelectDate,
  onAddGoal,
  onUpdateGoal,
  onDeleteGoal,
  onAddTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTaskCascade,
  onQuickScheduleTask,
}) => {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(640);
  const [showNewGoalModal, setShowNewGoalModal] = useState(false);
  const [taskModalState, setTaskModalState] = useState<{
    open: boolean;
    editingTask: TaskItem | null;
  }>({ open: false, editingTask: null });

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

  const rows = useMemo(
    () => flattenGoalTree(goals, tasks, collapsedIds, searchQuery, selectedDate),
    [goals, tasks, collapsedIds, searchQuery, selectedDate]
  );

  const hasRoutineTasks = useMemo(
    () => tasks.some((t) => t.taskKind === 'routine'),
    [tasks]
  );

  const totalHeight = rows.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(rows.length, startIndex + visibleCount);
  const visibleRows = rows.slice(startIndex, endIndex);

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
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

    // Ensure parent is expanded so newly created child is immediately visible
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (addingUnder.goalId) next.delete(addingUnder.goalId);
      if (addingUnder.parentId) next.delete(addingUnder.parentId);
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

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#141416]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#18181b] shrink-0">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Goals & Tasks
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {goals.filter((g) => !g.archived).length} active goals ·{' '}
            <span className="font-mono tabular-nums">{tasks.length}</span> tasks
            (standalone, daily routine, or nested)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasRoutineTasks && (
            <div className="flex items-center gap-1.5 mr-1">
              <span className="text-[11px] text-slate-500 dark:text-zinc-400 hidden sm:inline">
                Day:
              </span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => onSelectDate(e.target.value)}
                aria-label="Inspect routine tasks for date"
                className="px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 border border-slate-200 dark:border-zinc-700 rounded-lg"
              />
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter goals or tasks..."
              aria-label="Filter goals or tasks"
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-700 rounded-lg w-48 focus:outline-none focus:bg-white dark:focus:bg-zinc-950 focus:border-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={() => setTaskModalState({ open: true, editingTask: null })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-100 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Task
          </button>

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
            Adding under <strong className="text-slate-900 dark:text-zinc-100">{addingUnder.parentLabel}</strong>:
          </span>
          <input
            type="text"
            autoFocus
            maxLength={200}
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="Sub-task title..."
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
            Add Sub-task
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
              {searchQuery ? 'No matching goals or tasks.' : 'No active goals or tasks yet.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-sm">
              Create a standalone or daily routine task that can vary each day, or add a
              top-level goal with nested sub-tasks.
            </p>
            {!searchQuery && (
              <div className="mt-4 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setTaskModalState({ open: true, editingTask: null })}
                  className="px-4 py-2 text-xs font-medium text-slate-800 dark:text-zinc-100 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg"
                >
                  New Task
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewGoalModal(true)}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
                >
                  Create First Goal
                </button>
              </div>
            )}
          </div>
        ) : (
          <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
            {visibleRows.map((row, idx) => {
              const absoluteIndex = startIndex + idx;
              const topPx = absoluteIndex * ROW_HEIGHT;

              if (row.kind === 'section') {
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
                    className="flex items-center justify-between gap-3 px-6 bg-slate-50/80 dark:bg-zinc-900/90 border-b border-slate-200 dark:border-zinc-800"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                        {row.title}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-zinc-500">
                        {row.count}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTaskModalState({ open: true, editingTask: null })}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 border border-transparent hover:border-slate-200 dark:hover:border-zinc-700 rounded-md whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Task
                    </button>
                  </div>
                );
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
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => toggleCollapse(row.goal.id)}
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
                          aria-label={`Add task to ${row.goal.title}`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 border border-transparent hover:border-slate-200 dark:hover:border-zinc-700 rounded-md whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Sub-task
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

              // Nested or Standalone/Routine Task Row
              const indentPx = Math.min(row.depth * 24, 240);
              const resolvedTask = getTaskDisplayForDate(row.task, selectedDate);
              const isChecked = row.hasChildren
                ? row.progress.percent === 100
                : resolvedTask.completed;
              const isRoutine = row.task.taskKind === 'routine';
              const hasVariants = Boolean(
                row.task.dayVariants && Object.keys(row.task.dayVariants).length > 0
              );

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
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-zinc-600 group-hover:text-slate-500 dark:group-hover:text-zinc-400 shrink-0 cursor-grab" />

                    {row.hasChildren ? (
                      <button
                        type="button"
                        onClick={() => toggleCollapse(row.task.id)}
                        aria-expanded={!row.isCollapsed}
                        aria-label={`Toggle sub-tasks of ${resolvedTask.title}`}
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
                      onClick={() => onToggleTask(row.task.id, selectedDate)}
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
                          : !resolvedTask.activeOnDate && isRoutine
                          ? 'text-slate-400 dark:text-zinc-500'
                          : 'text-slate-800 dark:text-zinc-200'
                      }`}
                    >
                      {resolvedTask.title}
                    </span>

                    {isRoutine && (
                      <span
                        title={
                          hasVariants
                            ? 'Routine task with per-day variations'
                            : 'Recurring routine task'
                        }
                        className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400 whitespace-nowrap shrink-0"
                      >
                        <Repeat className="w-3 h-3" />
                        <span>
                          {formatRecurrenceSummary(row.task.recurrenceDays)}
                          {hasVariants ? ' · Varies' : ''}
                          {!resolvedTask.activeOnDate ? ' · Off' : ''}
                        </span>
                      </span>
                    )}

                    {!isRoutine && row.task.dueDate && (
                      <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-400 dark:text-zinc-500 shrink-0">
                        {row.task.dueDate}
                      </span>
                    )}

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

                      {row.depth === 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setTaskModalState({ open: true, editingTask: row.task })
                          }
                          aria-label={`Edit "${row.task.title}"`}
                          title="Edit task & daily schedule"
                          className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/60 dark:hover:bg-zinc-800 rounded-md"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setAddingUnder({
                            goalId: row.goal?.id ?? null,
                            parentId: row.task.id,
                            parentLabel: row.task.title,
                          })
                        }
                        aria-label={`Add child sub-task under "${row.task.title}"`}
                        title="Add nested sub-task"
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

      {/* Create / Edit Standalone or Routine Task Modal */}
      {taskModalState.open && (
        <TaskModal
          goals={goals}
          existingTask={taskModalState.editingTask}
          defaultDate={selectedDate}
          existingTasksCount={tasks.filter((t) => t.parentId === null).length}
          onClose={() => setTaskModalState({ open: false, editingTask: null })}
          onSave={(saved) => {
            if (taskModalState.editingTask) {
              onUpdateTask(saved);
            } else {
              onAddTask(saved);
            }
            setTaskModalState({ open: false, editingTask: null });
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

interface TaskModalProps {
  goals: Goal[];
  existingTask: TaskItem | null;
  defaultDate: string;
  existingTasksCount: number;
  onClose: () => void;
  onSave: (task: TaskItem) => void;
}

const TaskModal: React.FC<TaskModalProps> = ({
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

          {/* Optional Goal Link */}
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
