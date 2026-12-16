import React, { useMemo, useState } from 'react';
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
  formatDurationCompact,
  getTaskDisplayForDate,
} from '../core/cleanTime';
import { ACCENT_COLORS } from '../core/colors';
import { generateId } from '../core/security';
import {
  computeAllProgressRollups,
  getDescendantTaskIds,
  indexTasksByParent,
} from '../core/treeUtils';
import type { Goal, TaskItem } from '../core/types';
import { TaskModal, formatRecurrenceSummary } from './TaskModal';

interface TasksViewProps {
  goals: Goal[];
  tasks: TaskItem[];
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  onAddTask: (task: TaskItem) => void;
  onUpdateTask: (task: TaskItem) => void;
  onToggleTask: (taskId: string, dateKey?: string) => void;
  onDeleteTaskCascade: (taskIds: Set<string>) => void;
  onQuickScheduleTask: (task: TaskItem, goal: Goal | null, dateKey?: string) => void;
}

type TaskFilterTab = 'standalone' | 'routine' | 'once' | 'goal';

export const TasksView: React.FC<TasksViewProps> = ({
  goals,
  tasks,
  selectedDate,
  onSelectDate,
  onAddTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTaskCascade,
  onQuickScheduleTask,
}) => {
  const [filterTab, setFilterTab] = useState<TaskFilterTab>('standalone');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  // Quick inline task creator
  const [quickTitle, setQuickTitle] = useState('');
  const [quickKind, setQuickKind] = useState<'once' | 'routine'>('once');
  const [quickUseTime, setQuickUseTime] = useState(false);
  const [quickMinutes, setQuickMinutes] = useState(30);

  // Nested sub-task composer
  const [addingUnder, setAddingUnder] = useState<{
    goalId: string | null;
    parentId: string;
    parentLabel: string;
  } | null>(null);
  const [subTitle, setSubTitle] = useState('');
  const [subUseTime, setSubUseTime] = useState(false);
  const [subMinutes, setSubMinutes] = useState(30);

  // Inline optional time editor
  const [editingTime, setEditingTime] = useState<{
    id: string;
    minutes: number;
  } | null>(null);

  // Full Create / Edit modal (supports per-day variations & weekday selection)
  const [modalState, setModalState] = useState<{
    open: boolean;
    editingTask: TaskItem | null;
  }>({ open: false, editingTask: null });

  const goalMap = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);

  const { standaloneRoots, byParentId } = useMemo(
    () => indexTasksByParent(tasks),
    [tasks]
  );

  const { taskRollups } = useMemo(
    () => computeAllProgressRollups(goals, tasks, selectedDate),
    [goals, tasks, selectedDate]
  );

  const goalLinkedRootTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.parentId === null && t.goalId !== null)
        .sort((a, b) => a.order - b.order),
    [tasks]
  );

  const routineCount = useMemo(
    () => standaloneRoots.filter((t) => t.taskKind === 'routine').length,
    [standaloneRoots]
  );
  const onceCount = useMemo(
    () => standaloneRoots.filter((t) => t.taskKind !== 'routine').length,
    [standaloneRoots]
  );

  const matchesSearch = (task: TaskItem): boolean => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    if (task.title.toLowerCase().includes(q)) return true;
    if (
      task.dayVariants &&
      Object.values(task.dayVariants).some(
        (v) => v?.title && v.title.toLowerCase().includes(q)
      )
    ) {
      return true;
    }
    const children = byParentId.get(task.id) ?? [];
    return children.some((c) => matchesSearch(c));
  };

  const visibleRoots = useMemo(() => {
    let source: TaskItem[];
    if (filterTab === 'goal') {
      source = goalLinkedRootTasks;
    } else if (filterTab === 'routine') {
      source = standaloneRoots.filter((t) => t.taskKind === 'routine');
    } else if (filterTab === 'once') {
      source = standaloneRoots.filter((t) => t.taskKind !== 'routine');
    } else {
      source = standaloneRoots;
    }
    return source.filter(matchesSearch);
  }, [filterTab, standaloneRoots, goalLinkedRootTasks, searchQuery, byParentId]);

  const routineRows = useMemo(
    () => visibleRoots.filter((t) => t.taskKind === 'routine'),
    [visibleRoots]
  );
  const nonRoutineRows = useMemo(
    () => visibleRoots.filter((t) => t.taskKind !== 'routine'),
    [visibleRoots]
  );

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed) return;

    const est = quickUseTime
      ? Math.max(5, Math.min(1440, Math.round(quickMinutes || 30)))
      : null;

    onAddTask({
      id: generateId('tsk'),
      goalId: null,
      parentId: null,
      title: trimmed,
      estimatedMinutes: est,
      completed: false,
      taskKind: quickKind,
      dueDate: quickKind === 'once' ? selectedDate : null,
      recurrenceDays: quickKind === 'routine' ? [0, 1, 2, 3, 4, 5, 6] : null,
      completedDates: quickKind === 'routine' ? [] : undefined,
      dayVariants: null,
      order: standaloneRoots.length,
      createdAt: new Date().toISOString(),
    });

    setQuickTitle('');
    setQuickUseTime(false);
    setQuickMinutes(30);
    if (filterTab === 'goal') setFilterTab('standalone');
  };

  const handleSubmitSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingUnder) return;
    const trimmed = subTitle.trim();
    if (!trimmed) return;

    const siblings = byParentId.get(addingUnder.parentId) ?? [];
    onAddTask({
      id: generateId('tsk'),
      goalId: addingUnder.goalId,
      parentId: addingUnder.parentId,
      title: trimmed,
      estimatedMinutes: subUseTime
        ? Math.max(5, Math.min(1440, Math.round(subMinutes || 30)))
        : null,
      completed: false,
      order: siblings.length,
      createdAt: new Date().toISOString(),
    });

    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.add(addingUnder.parentId);
      return next;
    });
    setSubTitle('');
    setSubUseTime(false);
    setSubMinutes(30);
    setAddingUnder(null);
  };

  const commitInlineTime = (task: TaskItem, nextMinutes: number | null) => {
    const clamped =
      nextMinutes === null
        ? null
        : Math.max(5, Math.min(1440, Math.round(nextMinutes)));
    onUpdateTask({
      ...task,
      estimatedMinutes: clamped,
    });
    setEditingTime(null);
  };

  const renderTaskRow = (task: TaskItem, depth = 0): React.ReactNode => {
    const children = byParentId.get(task.id) ?? [];
    const hasChildren = children.length > 0;
    const q = searchQuery.trim();
    const isExpanded = Boolean(q) || expandedIds.has(task.id);
    const parentGoal = task.goalId ? goalMap.get(task.goalId) ?? null : null;
    const style = ACCENT_COLORS[parentGoal?.color ?? 'blue'];
    const resolved = getTaskDisplayForDate(task, selectedDate);
    const rollup = taskRollups.get(task.id);
    const isChecked = hasChildren
      ? (rollup?.percent ?? 0) === 100
      : resolved.completed;
    const isRoutine = task.taskKind === 'routine';
    const hasVariants = Boolean(
      task.dayVariants && Object.keys(task.dayVariants).length > 0
    );
    const indentPx = Math.min(depth * 24, 168);

    return (
      <React.Fragment key={task.id}>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(
              'application/x-meridian-task',
              JSON.stringify({
                taskId: task.id,
                goalId: parentGoal?.id ?? null,
                title: resolved.title,
                estimatedMinutes: resolved.estimatedMinutes ?? 60,
                color: parentGoal?.color ?? 'blue',
              })
            );
            e.dataTransfer.effectAllowed = 'copy';
          }}
          style={{ paddingLeft: `${24 + indentPx}px` }}
          className="flex items-center justify-between gap-3 pr-6 min-h-[48px] py-2 bg-white dark:bg-[#141416] border-b border-slate-100 dark:border-zinc-800/80 hover:bg-slate-50/90 dark:hover:bg-zinc-900/70 transition-colors group"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-zinc-600 group-hover:text-slate-500 dark:group-hover:text-zinc-400 shrink-0 cursor-grab" />

            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpand(task.id)}
                aria-expanded={isExpanded}
                aria-label={`Toggle sub-tasks of ${resolved.title}`}
                className="p-0.5 text-slate-400 dark:text-zinc-500 hover:text-slate-800 dark:hover:text-zinc-200 rounded shrink-0"
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}

            <button
              type="button"
              role="checkbox"
              aria-checked={isChecked}
              aria-label={`Mark "${resolved.title}" complete`}
              onClick={() => onToggleTask(task.id, selectedDate)}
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
                  : isRoutine && !resolved.activeOnDate
                  ? 'text-slate-400 dark:text-zinc-500'
                  : 'text-slate-800 dark:text-zinc-200'
              }`}
            >
              {resolved.title}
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
                  {formatRecurrenceSummary(task.recurrenceDays)}
                  {hasVariants ? ' · Varies' : ''}
                  {!resolved.activeOnDate ? ' · Off' : ''}
                </span>
              </span>
            )}

            {!isRoutine && task.dueDate && (
              <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-400 dark:text-zinc-500 shrink-0">
                {task.dueDate}
              </span>
            )}

            {parentGoal && depth === 0 && (
              <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 truncate max-w-[160px]">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.swatch}`} />
                <span className="truncate">{parentGoal.title}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasChildren && rollup && (
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                {rollup.completedCount}/{rollup.totalCount}
              </span>
            )}

            {editingTime?.id === task.id ? (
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
                      id: task.id,
                      minutes: Number(e.target.value) || 0,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitInlineTime(
                        task,
                        editingTime.minutes > 0 ? editingTime.minutes : null
                      );
                    } else if (e.key === 'Escape') {
                      setEditingTime(null);
                    }
                  }}
                  aria-label={`Time estimate in minutes for ${task.title}`}
                  className="w-16 px-1.5 py-0.5 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded"
                />
                <button
                  type="button"
                  onClick={() =>
                    commitInlineTime(
                      task,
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
                  onClick={() => commitInlineTime(task, null)}
                  title="Clear time estimate"
                  aria-label="Clear time estimate"
                  className="p-1 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              (() => {
                const displayMinutes = hasChildren
                  ? rollup?.totalMinutes ?? 0
                  : resolved.estimatedMinutes ?? 0;
                if (displayMinutes > 0) {
                  return (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingTime({
                          id: task.id,
                          minutes:
                            task.estimatedMinutes && task.estimatedMinutes > 0
                              ? task.estimatedMinutes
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
                    onClick={() => setEditingTime({ id: task.id, minutes: 30 })}
                    title="Set optional time"
                    aria-label={`Set time for ${resolved.title}`}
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
                onClick={() => onQuickScheduleTask(task, parentGoal, selectedDate)}
                aria-label={`Schedule "${resolved.title}" on calendar`}
                title="Schedule on calendar"
                className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-600 dark:text-zinc-300 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md whitespace-nowrap"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Schedule</span>
              </button>

              <button
                type="button"
                onClick={() => setModalState({ open: true, editingTask: task })}
                aria-label={`Edit "${task.title}"`}
                title="Edit task & daily schedule"
                className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/60 dark:hover:bg-zinc-800 rounded-md"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setAddingUnder({
                    goalId: task.goalId,
                    parentId: task.id,
                    parentLabel: resolved.title,
                  })
                }
                aria-label={`Add sub-task under "${task.title}"`}
                title="Add nested sub-task"
                className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/60 dark:hover:bg-zinc-800 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() =>
                  onDeleteTaskCascade(getDescendantTaskIds(task.id, tasks))
                }
                aria-label={`Delete "${task.title}"`}
                className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-md"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {isExpanded &&
          children
            .filter((c) => (q ? matchesSearch(c) : true))
            .map((child) => renderTaskRow(child, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#141416]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#18181b] shrink-0">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Tasks
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            <span className="font-mono tabular-nums">{routineCount}</span> routine ·{' '}
            <span className="font-mono tabular-nums">{onceCount}</span> one-off
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg">
            {(
              [
                { id: 'standalone', label: 'All Tasks' },
                { id: 'routine', label: 'Routines' },
                { id: 'once', label: 'One-off' },
                { id: 'goal', label: 'From Goals' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filterTab === tab.id
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => onSelectDate(e.target.value)}
            aria-label="Inspect routine tasks for date"
            className="px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 border border-slate-200 dark:border-zinc-700 rounded-lg"
          />

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tasks..."
              aria-label="Filter tasks"
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-700 rounded-lg w-44 focus:outline-none focus:bg-white dark:focus:bg-zinc-950 focus:border-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={() => setModalState({ open: true, editingTask: null })}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Task
          </button>
        </div>
      </div>

      {/* Quick Inline Add Bar */}
      <form
        onSubmit={handleQuickAdd}
        className="px-6 py-2.5 bg-slate-50/70 dark:bg-zinc-900/60 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center gap-2.5 shrink-0"
      >
        <input
          type="text"
          maxLength={200}
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder={
            quickKind === 'routine'
              ? 'Quick add daily routine task (edit to vary by day)...'
              : `Quick add task for ${selectedDate}...`
          }
          aria-label="Quick add task title"
          className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
        />

        <div className="inline-flex items-center p-0.5 bg-slate-200/70 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-lg">
          <button
            type="button"
            onClick={() => setQuickKind('once')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
              quickKind === 'once'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400'
            }`}
          >
            One-off
          </button>
          <button
            type="button"
            onClick={() => setQuickKind('routine')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
              quickKind === 'routine'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400'
            }`}
          >
            Daily Routine
          </button>
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox"
            checked={quickUseTime}
            onChange={(e) => setQuickUseTime(e.target.checked)}
            className="rounded border-slate-300 dark:border-zinc-700 accent-slate-900 dark:accent-zinc-100"
          />
          <span>Set time</span>
        </label>

        {quickUseTime && (
          <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-zinc-300">
            <input
              type="number"
              min={5}
              max={1440}
              step={5}
              value={quickMinutes}
              onChange={(e) => setQuickMinutes(Number(e.target.value) || 30)}
              aria-label="Task duration in minutes"
              className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
            />
            <span>min</span>
          </label>
        )}

        <button
          type="submit"
          className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg whitespace-nowrap"
        >
          Add
        </button>
      </form>

      {/* Nested Sub-task Composer Banner when active */}
      {addingUnder && (
        <form
          onSubmit={handleSubmitSubtask}
          className="px-6 py-2.5 bg-slate-50 dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center gap-3 shrink-0"
        >
          <span className="text-xs text-slate-600 dark:text-zinc-400 whitespace-nowrap">
            Adding sub-task under{' '}
            <strong className="text-slate-900 dark:text-zinc-100">
              {addingUnder.parentLabel}
            </strong>
            :
          </span>
          <input
            type="text"
            autoFocus
            maxLength={200}
            value={subTitle}
            onChange={(e) => setSubTitle(e.target.value)}
            placeholder="Sub-task title..."
            aria-label="New sub-task title"
            className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
          />
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={subUseTime}
              onChange={(e) => setSubUseTime(e.target.checked)}
              className="rounded border-slate-300 dark:border-zinc-700 accent-slate-900 dark:accent-zinc-100"
            />
            <span>Set time</span>
          </label>
          {subUseTime && (
            <input
              type="number"
              min={5}
              max={1440}
              step={5}
              value={subMinutes}
              onChange={(e) => setSubMinutes(Number(e.target.value) || 30)}
              aria-label="Sub-task minutes"
              className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg"
            />
          )}
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
          >
            Add Sub-task
          </button>
          <button
            type="button"
            onClick={() => setAddingUnder(null)}
            aria-label="Cancel sub-task"
            className="p-1 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* Task List Viewport */}
      <div className="flex-1 overflow-y-auto">
        {visibleRoots.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-zinc-200">
              {searchQuery
                ? 'No matching tasks.'
                : filterTab === 'goal'
                ? 'No goal-linked tasks yet.'
                : 'No tasks yet.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-sm">
              Add a one-off task above or create a routine task that repeats and varies each day of the week.
            </p>
            {!searchQuery && filterTab !== 'goal' && (
              <button
                type="button"
                onClick={() => setModalState({ open: true, editingTask: null })}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
              >
                Create First Task
              </button>
            )}
          </div>
        ) : (
          <div>
            {routineRows.length > 0 && (
              <div>
                <div className="px-6 py-2 bg-slate-50/80 dark:bg-zinc-900/90 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                    Routine Tasks ({selectedDate})
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-zinc-500">
                    {routineRows.length}
                  </span>
                </div>
                {routineRows.map((t) => renderTaskRow(t, 0))}
              </div>
            )}

            {nonRoutineRows.length > 0 && (
              <div>
                <div className="px-6 py-2 bg-slate-50/80 dark:bg-zinc-900/90 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                    {filterTab === 'goal' ? 'Tasks From Goals' : 'One-off Tasks'}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-zinc-500">
                    {nonRoutineRows.length}
                  </span>
                </div>
                {nonRoutineRows.map((t) => renderTaskRow(t, 0))}
              </div>
            )}
          </div>
        )}
      </div>

      {modalState.open && (
        <TaskModal
          goals={goals}
          existingTask={modalState.editingTask}
          defaultDate={selectedDate}
          existingTasksCount={tasks.filter((t) => t.parentId === null).length}
          onClose={() => setModalState({ open: false, editingTask: null })}
          onSave={(saved) => {
            if (modalState.editingTask) {
              onUpdateTask(saved);
            } else {
              onAddTask(saved);
            }
            setModalState({ open: false, editingTask: null });
          }}
        />
      )}
    </div>
  );
};
