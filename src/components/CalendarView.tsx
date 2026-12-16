import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Ghost,
  GripVertical,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDays,
  calculateDayBudget,
  calculatePlanVsReality,
  formatDateKey,
  formatDurationCompact,
  getSleepIntervals,
  getTaskDisplayForDate,
  getWeekDateKeys,
  getWeekStartKey,
  parseDateKey,
} from '../core/cleanTime';
import { ACCENT_COLORS, ACCENT_COLOR_LIST } from '../core/colors';
import { formatMinutesToTime, generateId, parseTimeToMinutes } from '../core/security';
import type {
  AccentColor,
  CalendarBlock,
  Goal,
  HolidayException,
  RoutineBlock,
  SessionLog,
  SleepConfig,
  TaskItem,
} from '../core/types';

interface CalendarViewProps {
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  sleepConfig: SleepConfig;
  routines: RoutineBlock[];
  holidays: HolidayException[];
  goals: Goal[];
  tasks: TaskItem[];
  blocks: CalendarBlock[];
  sessionLogs: SessionLog[];
  activeFocusBlockId: string | null;
  onCreateBlock: (block: CalendarBlock) => void;
  onUpdateBlock: (block: CalendarBlock) => void;
  onDeleteBlock: (blockId: string) => void;
  onStartFocus: (block: CalendarBlock, withReset: boolean) => void;
  onAddTask: (task: TaskItem) => void;
  onToggleTask: (taskId: string, dateKey?: string) => void;
}

const HOUR_HEIGHT = 56; // px per hour
const MINUTE_HEIGHT = HOUR_HEIGHT / 60;
const SNAP_MINUTES = 15;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function snapMinute(min: number): number {
  return Math.round(min / SNAP_MINUTES) * SNAP_MINUTES;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatHourGutterLabel(hour: number): string {
  if (hour === 0) return '';
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return '12 PM';
  return `${hour - 12} PM`;
}

interface DragOperation {
  mode: 'move' | 'resize' | 'create';
  blockId?: string;
  initialBlock?: CalendarBlock;
  dateKey: string;
  anchorMinute: number;
  currentMinute: number;
  offsetMinute: number;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  selectedDate,
  onSelectDate,
  sleepConfig,
  routines,
  holidays,
  goals,
  tasks,
  blocks,
  sessionLogs,
  activeFocusBlockId,
  onCreateBlock,
  onUpdateBlock,
  onDeleteBlock,
  onStartFocus,
  onAddTask,
  onToggleTask,
}) => {
  const [viewMode, setViewMode] = useState<'week' | 'day'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'day' : 'week'
  );
  const [showGhostOverlay, setShowGhostOverlay] = useState(false);
  const [showTaskDrawer, setShowTaskDrawer] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [useResetCountdown, setUseResetCountdown] = useState(true);
  const [dragOp, setDragOp] = useState<DragOperation | null>(null);
  const [editingBlock, setEditingBlock] = useState<CalendarBlock | null>(null);
  const [isNewBlockModal, setIsNewBlockModal] = useState(false);
  const [dropHoverDate, setDropHoverDate] = useState<string | null>(null);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [quickTaskKind, setQuickTaskKind] = useState<'once' | 'routine'>('once');
  const [nowMinute, setNowMinute] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const hasScrolledRef = useRef(false);

  // Scroll smoothly to wake window on initial mount
  React.useEffect(() => {
    if (scrollRef.current && !hasScrolledRef.current) {
      hasScrolledRef.current = true;
      const targetTop = Math.max(0, (sleepConfig.wakeMinute - 45) * MINUTE_HEIGHT);
      scrollRef.current.scrollTop = targetTop;
    }
  }, [sleepConfig.wakeMinute]);

  // Keep current-time line synced every minute
  React.useEffect(() => {
    const id = setInterval(() => {
      const now = new Date();
      setNowMinute(now.getHours() * 60 + now.getMinutes());
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  const todayKey = useMemo(() => formatDateKey(new Date()), []);
  const weekStartKey = useMemo(() => getWeekStartKey(selectedDate), [selectedDate]);

  const visibleDates = useMemo(
    () => (viewMode === 'week' ? getWeekDateKeys(weekStartKey) : [selectedDate]),
    [viewMode, weekStartKey, selectedDate]
  );

  const sleepIntervals = useMemo(() => getSleepIntervals(sleepConfig), [sleepConfig]);

  const budgetsByDate = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateDayBudget>>();
    for (const dk of visibleDates) {
      map.set(dk, calculateDayBudget(dk, sleepConfig, routines, holidays, blocks));
    }
    return map;
  }, [visibleDates, sleepConfig, routines, holidays, blocks]);

  const realityAudit = useMemo(
    () => calculatePlanVsReality(visibleDates, blocks, sessionLogs, goals),
    [visibleDates, blocks, sessionLogs, goals]
  );

  const goalMap = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);

  const { dayTasks, backlogTasks } = useMemo(() => {
    const scheduledTaskIds = new Set(
      blocks
        .filter((b) => b.taskId && b.date === selectedDate)
        .map((b) => b.taskId!)
    );
    const anyScheduledTaskIds = new Set(
      blocks.map((b) => b.taskId).filter((id): id is string => Boolean(id))
    );

    const forDay: Array<{
      task: TaskItem;
      display: ReturnType<typeof getTaskDisplayForDate>;
    }> = [];
    const backlog: TaskItem[] = [];

    for (const t of tasks) {
      if (t.taskKind === 'routine') {
        const display = getTaskDisplayForDate(t, selectedDate);
        if (display.activeOnDate) {
          forDay.push({ task: t, display });
        }
      } else if (t.dueDate === selectedDate) {
        const display = getTaskDisplayForDate(t, selectedDate);
        forDay.push({ task: t, display });
      } else if (!t.completed && !t.dueDate && !anyScheduledTaskIds.has(t.id) && !scheduledTaskIds.has(t.id)) {
        backlog.push(t);
      }
    }

    return {
      dayTasks: forDay.slice(0, 24),
      backlogTasks: backlog.slice(0, 20),
    };
  }, [tasks, blocks, selectedDate]);

  const handleQuickAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTaskTitle.trim();
    if (!trimmed) return;
    onAddTask({
      id: generateId('tsk'),
      goalId: null,
      parentId: null,
      title: trimmed,
      estimatedMinutes: null,
      completed: false,
      taskKind: quickTaskKind,
      dueDate: quickTaskKind === 'once' ? selectedDate : null,
      recurrenceDays: quickTaskKind === 'routine' ? [0, 1, 2, 3, 4, 5, 6] : null,
      completedDates: quickTaskKind === 'routine' ? [] : undefined,
      order: tasks.filter((t) => t.parentId === null).length,
      createdAt: new Date().toISOString(),
    });
    setQuickTaskTitle('');
    setQuickTaskOpen(false);
  };

  const handleNavigate = (direction: -1 | 1) => {
    const step = viewMode === 'week' ? 7 : 1;
    onSelectDate(addDays(selectedDate, direction * step));
  };

  const getMinuteFromPointer = (clientY: number, colEl: HTMLElement): number => {
    const rect = colEl.getBoundingClientRect();
    const relY = clientY - rect.top;
    return clamp(snapMinute(relY / MINUTE_HEIGHT), 0, 1440);
  };

  const handleColumnPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    dateKey: string
  ) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-calendar-block="true"]')) return;
    const minute = clamp(getMinuteFromPointer(e.clientY, e.currentTarget), 0, 1425);
    setDragOp({
      mode: 'create',
      dateKey,
      anchorMinute: minute,
      currentMinute: Math.min(1440, minute + 60),
      offsetMinute: 0,
    });
  };

  const handleBlockMovePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    block: CalendarBlock
  ) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    const colEl = (e.currentTarget.closest('[data-day-column]') as HTMLElement | null);
    const pointerMin = colEl
      ? getMinuteFromPointer(e.clientY, colEl)
      : block.startMinute;
    setDragOp({
      mode: 'move',
      blockId: block.id,
      initialBlock: block,
      dateKey: block.date,
      anchorMinute: block.startMinute,
      currentMinute: block.startMinute,
      offsetMinute: pointerMin - block.startMinute,
    });
  };

  const handleBlockResizePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    block: CalendarBlock
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setDragOp({
      mode: 'resize',
      blockId: block.id,
      initialBlock: block,
      dateKey: block.date,
      anchorMinute: block.startMinute,
      currentMinute: block.endMinute,
      offsetMinute: 0,
    });
  };

  const handleGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOp) return;
    const colEl = (e.target as HTMLElement).closest('[data-day-column]') as HTMLElement | null;
    if (!colEl) return;
    const dateKey = colEl.dataset.dayColumn ?? dragOp.dateKey;
    const pointerMin = getMinuteFromPointer(e.clientY, colEl);

    setDragOp((prev) => {
      if (!prev) return null;
      if (prev.mode === 'move' && prev.initialBlock) {
        const duration = prev.initialBlock.endMinute - prev.initialBlock.startMinute;
        const nextStart = clamp(
          snapMinute(pointerMin - prev.offsetMinute),
          0,
          1440 - duration
        );
        return { ...prev, dateKey, currentMinute: nextStart };
      }
      if (prev.mode === 'resize' && prev.initialBlock) {
        const nextEnd = clamp(
          snapMinute(pointerMin),
          prev.initialBlock.startMinute + SNAP_MINUTES,
          1440
        );
        return { ...prev, currentMinute: nextEnd };
      }
      return {
        ...prev,
        dateKey,
        currentMinute: clamp(snapMinute(pointerMin), 0, 1440),
      };
    });
  };

  const handleGridPointerUp = () => {
    if (!dragOp) return;
    if (dragOp.mode === 'create') {
      const start = Math.min(dragOp.anchorMinute, dragOp.currentMinute);
      let end = Math.max(dragOp.anchorMinute, dragOp.currentMinute);
      if (end - start < 30) {
        end = Math.min(1440, start + 60);
      }
      const defaultGoal = goals.find((g) => !g.archived) ?? null;
      const draft: CalendarBlock = {
        id: generateId('blk'),
        title: '',
        date: dragOp.dateKey,
        startMinute: start,
        endMinute: end,
        goalId: defaultGoal?.id ?? null,
        taskId: null,
        color: defaultGoal?.color ?? 'blue',
        plannedDate: dragOp.dateKey,
        plannedStartMinute: start,
        plannedEndMinute: end,
        status: 'planned',
      };
      setEditingBlock(draft);
      setIsNewBlockModal(true);
    } else if (dragOp.mode === 'move' && dragOp.initialBlock) {
      const duration = dragOp.initialBlock.endMinute - dragOp.initialBlock.startMinute;
      const nextStart = dragOp.currentMinute;
      const nextEnd = Math.min(1440, nextStart + duration);
      if (
        dragOp.dateKey !== dragOp.initialBlock.date ||
        nextStart !== dragOp.initialBlock.startMinute
      ) {
        onUpdateBlock({
          ...dragOp.initialBlock,
          date: dragOp.dateKey,
          startMinute: nextStart,
          endMinute: nextEnd,
        });
      }
    } else if (dragOp.mode === 'resize' && dragOp.initialBlock) {
      const nextEnd = Math.max(
        dragOp.initialBlock.startMinute + SNAP_MINUTES,
        dragOp.currentMinute
      );
      if (nextEnd !== dragOp.initialBlock.endMinute) {
        onUpdateBlock({
          ...dragOp.initialBlock,
          endMinute: nextEnd,
        });
      }
    }
    setDragOp(null);
  };

  const handleTaskDropOnColumn = (
    e: React.DragEvent<HTMLDivElement>,
    dateKey: string
  ) => {
    e.preventDefault();
    setDropHoverDate(null);
    const raw = e.dataTransfer.getData('application/x-meridian-task');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as {
        taskId: string;
        goalId: string | null;
        title: string;
        estimatedMinutes?: number | null;
        color: AccentColor;
      };
      const start = clamp(
        getMinuteFromPointer(e.clientY, e.currentTarget),
        0,
        1425
      );
      const duration = clamp(
        Math.round((payload.estimatedMinutes || 60) / 15) * 15,
        15,
        360
      );
      const end = Math.min(1440, start + duration);
      onCreateBlock({
        id: generateId('blk'),
        title: payload.title,
        date: dateKey,
        startMinute: start,
        endMinute: end,
        goalId: payload.goalId ?? null,
        taskId: payload.taskId,
        color: payload.color || 'blue',
        plannedDate: dateKey,
        plannedStartMinute: start,
        plannedEndMinute: end,
        status: 'planned',
      });
    } catch {
      // Ignore malformed drop payload
    }
  };

  const openQuickCreateModal = () => {
    const defaultGoal = goals.find((g) => !g.archived) ?? null;
    const start = Math.max(sleepConfig.wakeMinute, 540);
    setEditingBlock({
      id: generateId('blk'),
      title: '',
      date: selectedDate,
      startMinute: start,
      endMinute: Math.min(1440, start + 60),
      goalId: defaultGoal?.id ?? null,
      taskId: null,
      color: defaultGoal?.color ?? 'blue',
      plannedDate: selectedDate,
      plannedStartMinute: start,
      plannedEndMinute: Math.min(1440, start + 60),
      status: 'planned',
    });
    setIsNewBlockModal(true);
  };

  const rangeHeading = useMemo(() => {
    const first = parseDateKey(visibleDates[0]);
    const last = parseDateKey(visibleDates[visibleDates.length - 1]);
    if (visibleDates.length === 1) {
      return `${SHORT_DAYS[first.getDay()]}, ${SHORT_MONTHS[first.getMonth()]} ${first.getDate()}, ${first.getFullYear()}`;
    }
    const sameMonth = first.getMonth() === last.getMonth();
    return sameMonth
      ? `${SHORT_MONTHS[first.getMonth()]} ${first.getDate()}–${last.getDate()}, ${first.getFullYear()}`
      : `${SHORT_MONTHS[first.getMonth()]} ${first.getDate()} – ${SHORT_MONTHS[last.getMonth()]} ${last.getDate()}, ${last.getFullYear()}`;
  }, [visibleDates]);

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#141416]">
      {/* Contextual Calendar Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#18181b] shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center border border-slate-200 dark:border-zinc-700 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => handleNavigate(-1)}
              aria-label="Previous period"
              className="p-2 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onSelectDate(todayKey)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 border-x border-slate-200 dark:border-zinc-700 whitespace-nowrap"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleNavigate(1)}
              aria-label="Next period"
              className="p-2 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 tracking-tight whitespace-nowrap">
            {rangeHeading}
          </h2>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Day / Week Segmented Control */}
          <div
            role="group"
            aria-label="Calendar view mode"
            className="flex items-center p-0.5 bg-slate-100 dark:bg-zinc-900 rounded-lg border border-slate-200/80 dark:border-zinc-800"
          >
            <button
              type="button"
              onClick={() => setViewMode('day')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'day'
                  ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              Day
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'week'
                  ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              Week
            </button>
          </div>

          {/* Plan vs. Reality Ghost Overlay Toggle */}
          <button
            type="button"
            onClick={() => setShowGhostOverlay((v) => !v)}
            aria-pressed={showGhostOverlay}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              showGhostOverlay
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800'
            }`}
          >
            <Ghost className="w-3.5 h-3.5" />
            Plan vs. Reality
          </button>

          {/* 3-min Reset Option */}
          <label className="hidden xl:inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 select-none cursor-pointer px-2 py-1 rounded-md hover:bg-slate-50 dark:hover:bg-zinc-800">
            <input
              type="checkbox"
              checked={useResetCountdown}
              onChange={(e) => setUseResetCountdown(e.target.checked)}
              className="rounded border-slate-300 dark:border-zinc-600 text-slate-900 focus:ring-blue-600"
            />
            <span className="whitespace-nowrap">3m focus reset</span>
          </label>

          <button
            type="button"
            onClick={() => setShowTaskDrawer((v) => !v)}
            aria-label={showTaskDrawer ? 'Hide task drawer' : 'Show task drawer'}
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 rounded-lg hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            {showTaskDrawer ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
            Tasks
          </button>

          <button
            type="button"
            onClick={openQuickCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Block
          </button>
        </div>
      </div>

      {/* Plan vs. Reality Audit Summary Strip (visible when Ghost Overlay enabled) */}
      {showGhostOverlay && (
        <div
          data-testid="plan-vs-reality-strip"
          className="px-5 py-3 bg-slate-50 dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 shrink-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 text-xs">
              <span className="font-semibold text-slate-900 dark:text-zinc-100">
                Plan vs. Reality Audit
              </span>
              <span className="text-slate-500 dark:text-zinc-400">
                Planned{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                  {formatDurationCompact(realityAudit.totalPlannedMinutes)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">
                ·
              </span>
              <span className="text-slate-500 dark:text-zinc-400">
                Logged{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                  {formatDurationCompact(realityAudit.totalActualMinutes)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">
                ·
              </span>
              <span className="text-slate-500 dark:text-zinc-400">
                Drift{' '}
                <strong
                  className={`font-mono tabular-nums ${
                    realityAudit.totalDriftMinutes >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {realityAudit.totalDriftMinutes > 0 ? '+' : ''}
                  {formatDurationCompact(realityAudit.totalDriftMinutes)}
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              {realityAudit.byGoal.map((item) => {
                const style = ACCENT_COLORS[item.color];
                return (
                  <div key={item.goalId} className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-xs ${style.swatch}`} />
                    <span className="text-slate-700 dark:text-zinc-300 font-medium truncate max-w-[160px]">
                      {item.goalTitle}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                      {formatDurationCompact(item.actualMinutes)} /{' '}
                      {formatDurationCompact(item.plannedMinutes)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Main Split: Calendar Grid + Optional Unscheduled Tasks Rail */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Calendar Surface */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-x-auto">
          <div
            className={`flex-1 flex flex-col min-h-0 ${
              viewMode === 'week' ? 'min-w-[760px]' : 'min-w-0'
            }`}
          >
          {/* Day Column Headers */}
          <div className="flex border-b border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-[#18181b] shrink-0 pr-[10px]">
            <div className="w-16 shrink-0 border-r border-slate-200 dark:border-zinc-800 flex items-center justify-center text-[11px] font-medium text-slate-400 dark:text-zinc-500">
              Time
            </div>
            <div
              className="flex-1 grid"
              style={{
                gridTemplateColumns: `repeat(${visibleDates.length}, minmax(0, 1fr))`,
              }}
            >
              {visibleDates.map((dk) => {
                const dt = parseDateKey(dk);
                const isToday = dk === todayKey;
                const budget = budgetsByDate.get(dk);
                return (
                  <div
                    key={dk}
                    className={`px-2 py-2 border-r last:border-r-0 border-slate-200 dark:border-zinc-800 min-w-0 overflow-hidden ${
                      isToday ? 'bg-blue-50/60 dark:bg-blue-950/30' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDate(dk)}
                      className="flex items-baseline gap-1.5 text-left w-full min-w-0"
                    >
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          isToday
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-500 dark:text-zinc-400'
                        }`}
                      >
                        {SHORT_DAYS[dt.getDay()]}
                      </span>
                      <span
                        className={`text-sm font-semibold font-mono tabular-nums shrink-0 ${
                          isToday
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-900 dark:text-zinc-100'
                        }`}
                      >
                        {dt.getDate()}
                      </span>
                    </button>

                    {budget && (
                      <div
                        title="Clean Time remaining this day"
                        className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400 truncate mt-0.5"
                      >
                        {formatDurationCompact(budget.cleanTimeMinutes)} free
                      </div>
                    )}

                    {budget?.isHoliday && (
                      <div className="mt-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate">
                        Holiday: {budget.holidayLabel}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Scrollable 24-hour Grid */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto select-none relative bg-white dark:bg-[#141416]"
            onPointerMove={handleGridPointerMove}
            onPointerUp={handleGridPointerUp}
            onPointerLeave={handleGridPointerUp}
          >
            <div
              className="flex relative"
              style={{ height: `${24 * HOUR_HEIGHT}px` }}
            >
              {/* Left Time Gutter */}
              <div className="w-16 shrink-0 border-r border-slate-200 dark:border-zinc-800 relative bg-white dark:bg-[#141416]">
                {HOURS.map((h) => (
                  <div
                    key={h}
                    className="absolute right-2.5 -translate-y-2 text-[11px] font-medium tabular-nums text-slate-400 dark:text-zinc-500"
                    style={{ top: `${h * HOUR_HEIGHT}px` }}
                  >
                    {formatHourGutterLabel(h)}
                  </div>
                ))}
              </div>

              {/* Day Columns */}
              <div
                className="flex-1 grid relative"
                style={{
                  gridTemplateColumns: `repeat(${visibleDates.length}, minmax(0, 1fr))`,
                }}
              >
                {visibleDates.map((dk) => {
                  const budget = budgetsByDate.get(dk);
                  const dayBlocks = blocks.filter((b) => b.date === dk);
                  const dayGhosts = showGhostOverlay
                    ? blocks.filter((b) => b.plannedDate === dk)
                    : [];
                  const dayLogs = showGhostOverlay
                    ? sessionLogs.filter((l) => l.date === dk)
                    : [];
                  const isToday = dk === todayKey;

                  return (
                    <div
                      key={dk}
                      data-day-column={dk}
                      onPointerDown={(e) => handleColumnPointerDown(e, dk)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dropHoverDate !== dk) setDropHoverDate(dk);
                      }}
                      onDragLeave={() => {
                        if (dropHoverDate === dk) setDropHoverDate(null);
                      }}
                      onDrop={(e) => handleTaskDropOnColumn(e, dk)}
                      className={`relative border-r last:border-r-0 border-slate-200 dark:border-zinc-800 transition-colors ${
                        dropHoverDate === dk
                          ? 'bg-blue-50/40 dark:bg-blue-950/25'
                          : 'bg-white dark:bg-[#141416]'
                      }`}
                    >
                      {/* Sleep Baseline Shading (behind hour lines so every hour line remains crisp) */}
                      {sleepIntervals.map((iv, idx) => (
                        <div
                          key={`sleep_${idx}`}
                          aria-hidden="true"
                          className="absolute inset-x-0 bg-slate-100/75 dark:bg-zinc-900/65 pointer-events-none z-0"
                          style={{
                            top: `${iv.start * MINUTE_HEIGHT}px`,
                            height: `${(iv.end - iv.start) * MINUTE_HEIGHT}px`,
                          }}
                        >
                          {iv.end - iv.start >= 90 && (
                            <span className="block px-2 pt-1 text-[10px] font-medium text-slate-400 dark:text-zinc-600">
                              Sleep baseline
                            </span>
                          )}
                        </div>
                      ))}

                      {/* Crisp Hour Horizontal Separator Lines */}
                      {HOURS.map((h) => (
                        <div
                          key={h}
                          className="absolute inset-x-0 border-t border-slate-200/90 dark:border-zinc-800 pointer-events-none z-[1]"
                          style={{ top: `${h * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                        />
                      ))}

                      {/* Live Current-Time Red Line & Dot */}
                      {isToday && (
                        <div
                          aria-hidden="true"
                          className="absolute inset-x-0 z-30 pointer-events-none flex items-center"
                          style={{ top: `${nowMinute * MINUTE_HEIGHT}px` }}
                        >
                          <span className="-ml-1.5 w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0 shadow-xs" />
                          <div className="flex-1 h-[2px] bg-rose-500" />
                        </div>
                      )}

                      {/* Recurring Routine Masking Blocks — strictly muted neutral grey */}
                      {budget?.activeRoutines.map((r, idx) => (
                        <div
                          key={`rtn_${r.routineId}_${idx}`}
                          data-routine-block="true"
                          className="absolute left-1 right-1 rounded-md bg-slate-200/75 dark:bg-zinc-800/80 border border-slate-300/80 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 routine-hatch px-2 py-1 pointer-events-none overflow-hidden z-10"
                          style={{
                            top: `${r.startMinute * MINUTE_HEIGHT + 1}px`,
                            height: `${Math.max(
                              18,
                              (r.endMinute - r.startMinute) * MINUTE_HEIGHT - 2
                            )}px`,
                          }}
                        >
                          <div className="text-[11px] font-medium text-slate-600 dark:text-zinc-300 truncate">
                            {r.label}
                          </div>
                          {r.endMinute - r.startMinute >= 45 && (
                            <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                              {formatMinutesToTime(r.startMinute)}–
                              {formatMinutesToTime(r.endMinute)}
                            </div>
                          )}
                        </div>
                      ))}

                      {/* Plan-vs-Reality Ghost Outlines (original planned position) */}
                      {dayGhosts.map((g) => {
                        const style = ACCENT_COLORS[g.color];
                        return (
                          <div
                            key={`ghost_${g.id}`}
                            data-ghost-block="true"
                            className={`absolute left-1 right-1 rounded-md border-2 border-dashed ${style.ghostBorder} ghost-outline px-2 py-1 pointer-events-none z-10`}
                            style={{
                              top: `${g.plannedStartMinute * MINUTE_HEIGHT + 1}px`,
                              height: `${Math.max(
                                20,
                                (g.plannedEndMinute - g.plannedStartMinute) *
                                  MINUTE_HEIGHT -
                                  2
                              )}px`,
                            }}
                          >
                            <div className="text-[10px] font-mono text-slate-600 dark:text-zinc-300 truncate">
                              Planned: {g.title}
                            </div>
                          </div>
                        );
                      })}

                      {/* Actual Logged Session Bars when Ghost Overlay is active */}
                      {dayLogs.map((log) => (
                        <div
                          key={`log_${log.id}`}
                          className="absolute right-1.5 w-2 rounded-full bg-slate-900/75 dark:bg-zinc-200/80 z-30 pointer-events-none"
                          title={`Logged ${log.actualMinutes}m (${log.outcome})`}
                          style={{
                            top: `${log.actualStartMinute * MINUTE_HEIGHT + 2}px`,
                            height: `${Math.max(
                              12,
                              Math.max(10, log.actualEndMinute - log.actualStartMinute) *
                                MINUTE_HEIGHT -
                                4
                            )}px`,
                          }}
                        />
                      ))}

                      {/* Drag-to-create preview */}
                      {dragOp?.mode === 'create' && dragOp.dateKey === dk && (
                        <div
                          className="absolute left-1.5 right-1.5 rounded-md bg-blue-600/20 border border-blue-600 pointer-events-none z-30 px-2 py-1"
                          style={{
                            top: `${Math.min(dragOp.anchorMinute, dragOp.currentMinute) * MINUTE_HEIGHT}px`,
                            height: `${Math.max(
                              20,
                              Math.abs(dragOp.currentMinute - dragOp.anchorMinute) *
                                MINUTE_HEIGHT
                            )}px`,
                          }}
                        >
                          <span className="text-[11px] font-mono font-medium text-blue-900 dark:text-blue-200">
                            {formatMinutesToTime(
                              Math.min(dragOp.anchorMinute, dragOp.currentMinute)
                            )}{' '}
                            –{' '}
                            {formatMinutesToTime(
                              Math.max(dragOp.anchorMinute, dragOp.currentMinute)
                            )}
                          </span>
                        </div>
                      )}

                      {/* Crisp High-Contrast Goal-Linked Time Blocks */}
                      {dayBlocks.map((block) => {
                        const isDraggingThis =
                          dragOp && dragOp.blockId === block.id;
                        const displayStart =
                          isDraggingThis && dragOp.mode === 'move'
                            ? dragOp.currentMinute
                            : block.startMinute;
                        const displayEnd =
                          isDraggingThis && dragOp.mode === 'move'
                            ? displayStart + (block.endMinute - block.startMinute)
                            : isDraggingThis && dragOp.mode === 'resize'
                            ? dragOp.currentMinute
                            : block.endMinute;

                        // If moved across columns during drag, render in target column
                        if (
                          isDraggingThis &&
                          dragOp.mode === 'move' &&
                          dragOp.dateKey !== dk
                        ) {
                          return null;
                        }

                        const style = ACCENT_COLORS[block.color];
                        const heightPx = Math.max(
                          24,
                          (displayEnd - displayStart) * MINUTE_HEIGHT - 2
                        );
                        const linkedGoal = block.goalId
                          ? goalMap.get(block.goalId)
                          : null;
                        const isFocusing = activeFocusBlockId === block.id;

                        return (
                          <div
                            key={block.id}
                            data-calendar-block="true"
                            onPointerDown={(e) => handleBlockMovePointerDown(e, block)}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setEditingBlock(block);
                              setIsNewBlockModal(false);
                            }}
                            className={`absolute left-1.5 right-1.5 rounded-md border ${style.blockBg} ${style.blockBorder} ${style.blockText} px-2 py-1 z-20 cursor-grab active:cursor-grabbing shadow-xs transition-shadow group overflow-hidden ${
                              isFocusing ? 'ring-2 ring-slate-900 dark:ring-zinc-100 ring-offset-1 dark:ring-offset-[#141416]' : ''
                            } ${showGhostOverlay ? 'opacity-90' : ''}`}
                            style={{
                              top: `${displayStart * MINUTE_HEIGHT + 1}px`,
                              height: `${heightPx}px`,
                            }}
                          >
                            <div className="pr-6 min-w-0">
                              <div className="text-[11px] font-semibold leading-snug line-clamp-2 break-words">
                                {block.title}
                              </div>
                              {heightPx >= 42 && (
                                <div
                                  className={`text-[10px] font-mono tabular-nums mt-0.5 ${style.blockSubtext} truncate`}
                                >
                                  {formatMinutesToTime(displayStart)}–
                                  {formatMinutesToTime(displayEnd)}
                                  {viewMode === 'day' && linkedGoal
                                    ? ` · ${linkedGoal.title}`
                                    : ''}
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onStartFocus(block, useResetCountdown);
                              }}
                              aria-label={`Start focus for ${block.title}`}
                              title="Start focus timer"
                              className="absolute top-1 right-1 p-1 rounded bg-white/15 hover:bg-white/30 text-white transition-colors"
                            >
                              <Play className="w-2.5 h-2.5 fill-current" />
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingBlock(block);
                                setIsNewBlockModal(false);
                              }}
                              aria-label={`Edit ${block.title}`}
                              title="Edit block"
                              className="absolute bottom-1.5 right-1 px-1.5 py-0.5 rounded bg-slate-900/35 hover:bg-slate-900/55 text-white text-[10px] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                            >
                              Edit
                            </button>

                            {heightPx >= 64 && block.status !== 'planned' && (
                              <div
                                className={`text-[10px] mt-0.5 font-medium ${style.blockSubtext}`}
                              >
                                {block.status === 'completed'
                                  ? 'Completed'
                                  : block.status === 'abandoned'
                                  ? 'Ended early'
                                  : 'In focus'}
                              </div>
                            )}

                            {/* Bottom Edge Resize Handle */}
                            <div
                              onPointerDown={(e) =>
                                handleBlockResizePointerDown(e, block)
                              }
                              aria-label={`Resize ${block.title}`}
                              className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize hover:bg-white/25"
                            />
                          </div>
                        );
                      })}

                      {/* Cross-day dragged block preview */}
                      {dragOp?.mode === 'move' &&
                        dragOp.initialBlock &&
                        dragOp.dateKey === dk &&
                        dragOp.initialBlock.date !== dk && (
                          <div
                            className={`absolute left-1.5 right-1.5 rounded-md border ${
                              ACCENT_COLORS[dragOp.initialBlock.color].blockBg
                            } ${
                              ACCENT_COLORS[dragOp.initialBlock.color].blockBorder
                            } text-white px-2 py-1 z-30 opacity-90 pointer-events-none`}
                            style={{
                              top: `${dragOp.currentMinute * MINUTE_HEIGHT + 1}px`,
                              height: `${Math.max(
                                24,
                                (dragOp.initialBlock.endMinute -
                                  dragOp.initialBlock.startMinute) *
                                  MINUTE_HEIGHT -
                                  2
                              )}px`,
                            }}
                          >
                            <div className="text-xs font-semibold truncate">
                              {dragOp.initialBlock.title}
                            </div>
                            <div className="text-[10px] font-mono tabular-nums opacity-85">
                              {formatMinutesToTime(dragOp.currentMinute)}–
                              {formatMinutesToTime(
                                dragOp.currentMinute +
                                  (dragOp.initialBlock.endMinute -
                                    dragOp.initialBlock.startMinute)
                              )}
                            </div>
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          </div>
        </div>

        {/* Tasks Side Rail (Daily/Routine checklist + Drag directly onto calendar) */}
        {showTaskDrawer && (
          <aside
            aria-label="Tasks for selected day and drag onto calendar"
            className="hidden lg:flex flex-col w-68 shrink-0 border-l border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-[#18181b]"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  Tasks
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  Check off or drag onto grid
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickTaskOpen((v) => !v)}
                aria-label="Add quick task"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-md"
              >
                <Plus className="w-3 h-3" />
                Add
              </button>
            </div>

            {quickTaskOpen && (
              <form
                onSubmit={handleQuickAddTask}
                className="p-3 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2"
              >
                <input
                  type="text"
                  autoFocus
                  maxLength={200}
                  value={quickTaskTitle}
                  onChange={(e) => setQuickTaskTitle(e.target.value)}
                  placeholder="Task title..."
                  aria-label="Quick task title"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-md focus:outline-none focus:border-blue-600"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setQuickTaskKind('once')}
                      className={`px-2 py-0.5 rounded border ${
                        quickTaskKind === 'once'
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                          : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      {selectedDate}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickTaskKind('routine')}
                      className={`px-2 py-0.5 rounded border ${
                        quickTaskKind === 'routine'
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                          : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      Daily
                    </button>
                  </div>
                  <button
                    type="submit"
                    className="px-2.5 py-1 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 rounded-md"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}

            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {dayTasks.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 px-0.5">
                    For {selectedDate}
                  </div>
                  {dayTasks.map(({ task, display }) => {
                    const goal = task.goalId ? goalMap.get(task.goalId) : undefined;
                    const color = goal?.color ?? 'blue';
                    const swatch = ACCENT_COLORS[color].swatch;
                    return (
                      <div
                        key={task.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            'application/x-meridian-task',
                            JSON.stringify({
                              taskId: task.id,
                              goalId: task.goalId,
                              title: display.title,
                              estimatedMinutes: display.estimatedMinutes ?? 60,
                              color,
                            })
                          );
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        className="group bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg px-2.5 py-2 hover:border-slate-300 dark:hover:border-zinc-700 cursor-grab active:cursor-grabbing transition-colors"
                      >
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={display.completed}
                            aria-label={`Mark "${display.title}" complete`}
                            onClick={() => onToggleTask(task.id, selectedDate)}
                            className={`mt-0.5 w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 transition-colors ${
                              display.completed
                                ? `${swatch} border-transparent text-white`
                                : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-950'
                            }`}
                          >
                            {display.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-xs font-medium leading-snug ${
                                display.completed
                                  ? 'line-through text-slate-400 dark:text-zinc-500'
                                  : 'text-slate-800 dark:text-zinc-200'
                              }`}
                            >
                              {display.title}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                              {display.isRoutine ? (
                                <Repeat className="w-3 h-3 shrink-0" />
                              ) : (
                                <span className={`w-1.5 h-1.5 rounded-xs ${swatch}`} />
                              )}
                              <span className="truncate">
                                {goal?.title ?? (display.isRoutine ? 'Routine' : 'Task')}
                              </span>
                              {display.estimatedMinutes != null && display.estimatedMinutes > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums shrink-0">
                                    {display.estimatedMinutes}m
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-1.5">
                {dayTasks.length > 0 && backlogTasks.length > 0 && (
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 px-0.5">
                    Ready to Schedule
                  </div>
                )}
                {dayTasks.length === 0 && backlogTasks.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 px-1 py-4">
                    No tasks yet. Click Add above or add goals & routine tasks in Goals & Tasks.
                  </p>
                ) : (
                  backlogTasks.map((task) => {
                    const goal = task.goalId ? goalMap.get(task.goalId) : undefined;
                    const color = goal?.color ?? 'blue';
                    const swatch = ACCENT_COLORS[color].swatch;
                    return (
                      <div
                        key={task.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            'application/x-meridian-task',
                            JSON.stringify({
                              taskId: task.id,
                              goalId: task.goalId,
                              title: task.title,
                              estimatedMinutes: task.estimatedMinutes ?? 60,
                              color,
                            })
                          );
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        className="group bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg px-2.5 py-2 hover:border-slate-300 dark:hover:border-zinc-700 cursor-grab active:cursor-grabbing transition-colors"
                      >
                        <div className="flex items-start gap-2">
                          <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-slate-800 dark:text-zinc-200 leading-snug">
                              {task.title}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                              <span className={`w-1.5 h-1.5 rounded-xs ${swatch}`} />
                              <span className="truncate">
                                {goal?.title ?? 'Standalone'}
                              </span>
                              {task.estimatedMinutes != null && task.estimatedMinutes > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums shrink-0">
                                    {task.estimatedMinutes}m
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Block Create / Edit Modal */}
      {editingBlock && (
        <BlockEditorModal
          block={editingBlock}
          isNew={isNewBlockModal}
          goals={goals}
          onClose={() => setEditingBlock(null)}
          onSave={(saved) => {
            if (isNewBlockModal) {
              onCreateBlock(saved);
            } else {
              onUpdateBlock(saved);
            }
            setEditingBlock(null);
          }}
          onDelete={(id) => {
            onDeleteBlock(id);
            setEditingBlock(null);
          }}
          onStartFocus={(blk) => {
            setEditingBlock(null);
            onStartFocus(blk, useResetCountdown);
          }}
        />
      )}
    </div>
  );
};

interface BlockEditorModalProps {
  block: CalendarBlock;
  isNew: boolean;
  goals: Goal[];
  onClose: () => void;
  onSave: (block: CalendarBlock) => void;
  onDelete: (blockId: string) => void;
  onStartFocus: (block: CalendarBlock) => void;
}

const BlockEditorModal: React.FC<BlockEditorModalProps> = ({
  block,
  isNew,
  goals,
  onClose,
  onSave,
  onDelete,
  onStartFocus,
}) => {
  const [title, setTitle] = useState(block.title);
  const [date, setDate] = useState(block.date);
  const [startStr, setStartStr] = useState(formatMinutesToTime(block.startMinute));
  const [endStr, setEndStr] = useState(formatMinutesToTime(block.endMinute));
  const [goalId, setGoalId] = useState<string>(block.goalId ?? '');
  const [color, setColor] = useState<AccentColor>(block.color);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Enter a clear title for this execution block.');
      return;
    }
    try {
      const startMin = parseTimeToMinutes(startStr);
      const endMin = parseTimeToMinutes(endStr);
      if (endMin <= startMin) {
        setError('End time must be after start time.');
        return;
      }
      onSave({
        ...block,
        title: trimmed,
        date,
        startMinute: startMin,
        endMinute: endMin,
        goalId: goalId || null,
        color,
        plannedDate: isNew ? date : block.plannedDate,
        plannedStartMinute: isNew ? startMin : block.plannedStartMinute,
        plannedEndMinute: isNew ? endMin : block.plannedEndMinute,
      });
    } catch {
      setError('Use valid HH:MM times.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="block-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800">
          <h3 id="block-modal-title" className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            {isNew ? 'Schedule Execution Block' : 'Edit Execution Block'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close block editor"
            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200 rounded"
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
              htmlFor="block-title-input"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
            >
              Block Title
            </label>
            <input
              id="block-title-input"
              type="text"
              autoFocus
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Draft system architecture spec"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="block-date-input"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                Date
              </label>
              <input
                id="block-date-input"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="block-start-input"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                Start
              </label>
              <input
                id="block-start-input"
                type="time"
                step={900}
                value={startStr}
                onChange={(e) => setStartStr(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="block-end-input"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                End
              </label>
              <input
                id="block-end-input"
                type="time"
                step={900}
                value={endStr}
                onChange={(e) => setEndStr(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="block-goal-select"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
            >
              Linked Goal
            </label>
            <select
              id="block-goal-select"
              value={goalId}
              onChange={(e) => {
                const nextId = e.target.value;
                setGoalId(nextId);
                const g = goals.find((item) => item.id === nextId);
                if (g) setColor(g.color);
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-zinc-700 rounded-lg bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            >
              <option value="">No linked goal</option>
              {goals
                .filter((g) => !g.archived)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
              Accent Color
            </span>
            <div className="flex items-center gap-2">
              {ACCENT_COLOR_LIST.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Select ${ACCENT_COLORS[c].label} color`}
                  aria-pressed={color === c}
                  className={`w-7 h-7 rounded-md ${ACCENT_COLORS[c].swatch} transition-transform ${
                    color === c
                      ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-zinc-100 dark:ring-offset-zinc-900 scale-105'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              {!isNew && (
                <>
                  <button
                    type="button"
                    onClick={() => onDelete(block.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartFocus(block)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Start Focus
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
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
                {isNew ? 'Schedule Block' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
