import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  Clock,
  FileCode2,
  FolderTree,
  HardDriveDownload,
  Lock,
  Menu,
  Moon,
  Paintbrush,
  Redo2,
  Search,
  SlidersHorizontal,
  StickyNote,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import { AiCommandModal } from './components/AiCommandModal';
import { BackupSyncView } from './components/BackupSyncView';
import { CalendarView } from './components/CalendarView';
import { FocusBar } from './components/FocusBar';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { GoalsTreeView } from './components/GoalsTreeView';
import { NotesView } from './components/NotesView';
import { PersonalizationPanel } from './components/PersonalizationPanel';
import { QuitTaxModal } from './components/QuitTaxModal';
import { RoutinesView } from './components/RoutinesView';
import { TasksView } from './components/TasksView';
import { VaultLockScreen } from './components/VaultLockScreen';
import {
  calculateDayBudget,
  calculateWeekBudget,
  formatDateKey,
  formatDurationCompact,
  getWeekStartKey,
} from './core/cleanTime';
import { ACCENT_COLORS } from './core/colors';
import { useSafeBlobUrl } from './core/imageSanitizer';
import {
  type EncryptedLocalVaultRecord,
  clearEncryptedLocalVault,
  flushPendingWorkspaceSave,
  loadEncryptedLocalVault,
  loadMediaBlob,
  loadWorkspaceState,
  saveWorkspaceStateImmediate,
  scheduleWorkspaceSave,
} from './core/indexedDb';
import {
  type VaultSessionSummary,
  lockWorkspaceWithActiveAccount,
  subscribeVaultSession,
} from './core/vaultClient';
import { WorkspaceStateSchema, generateId } from './core/security';
import { createSeedWorkspaceState } from './core/seedData';
import {
  applyAiCommandDiff,
  commitStateChange,
  createInitialHistory,
  redoState,
  undoState,
  type AiDiffSummary,
  type HistoryState,
} from './core/store';
import type {
  ActiveFocusSession,
  CalendarBlock,
  Goal,
  HolidayException,
  PersonalizationConfig,
  QuickNote,
  RoutineBlock,
  SessionLog,
  SleepConfig,
  TaskItem,
  WorkspaceState,
  WorkspaceTab,
} from './core/types';

const RESET_COUNTDOWN_SECONDS = 180; // 3-minute focus-reset breathing countdown

export default function App() {
  const [history, setHistory] = useState<HistoryState>(() =>
    createInitialHistory(createSeedWorkspaceState())
  );
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('calendar');
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    formatDateKey(new Date())
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Local theme preference ('light' | 'dark') persisted to localStorage
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const stored = window.localStorage.getItem('meridian-theme');
      if (stored === 'dark' || stored === 'light') return stored;
      if (
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
      ) {
        return 'dark';
      }
    } catch {
      // Ignore storage access errors
    }
    return 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('meridian-theme', theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  // Modals & Guardrailed Modes
  const [searchOpen, setSearchOpen] = useState(false);
  const [aiModalState, setAiModalState] = useState<{
    open: boolean;
    tab: 'prompt' | 'paste';
    initialJson?: string;
  }>({ open: false, tab: 'paste' });
  const [customizeMode, setCustomizeMode] = useState(false);

  // Local personalization cover blob (revoked safely via useSafeBlobUrl)
  const [coverBlob, setCoverBlob] = useState<Blob | null>(null);
  const coverUrl = useSafeBlobUrl(coverBlob);

  // Focus Execution Mode & Quit-Tax Friction
  const [focusSession, setFocusSession] = useState<ActiveFocusSession | null>(
    null
  );
  const [quitTaxOpen, setQuitTaxOpen] = useState(false);

  // Zero-knowledge Encrypted Vault Lock state & active RAM session
  const [lockedVaultRecord, setLockedVaultRecord] =
    useState<EncryptedLocalVaultRecord | null>(null);
  const [vaultSession, setVaultSession] = useState<VaultSessionSummary | null>(
    null
  );

  const state = history.present;

  useEffect(() => {
    return subscribeVaultSession((nextSession) => {
      setVaultSession(nextSession);
    });
  }, []);

  // Hydrate single source of truth from IndexedDB on mount (checking encrypted lock first)
  useEffect(() => {
    let active = true;
    void (async () => {
      const locked = await loadEncryptedLocalVault();
      if (!active) return;
      if (locked) {
        setLockedVaultRecord(locked);
        setHydrated(true);
        return;
      }

      const saved = await loadWorkspaceState();
      if (!active) return;
      if (saved) {
        const parsed = WorkspaceStateSchema.safeParse(saved);
        if (parsed.success) {
          setHistory(createInitialHistory(parsed.data));
          if (parsed.data.personalization.coverImageId) {
            const blob = await loadMediaBlob(
              parsed.data.personalization.coverImageId
            );
            if (active) setCoverBlob(blob);
          }
          setHydrated(true);
          return;
        }
      }
      // First run: persist initial deterministic seed workspace to IndexedDB
      const initial = createSeedWorkspaceState();
      await saveWorkspaceStateImmediate(initial);
      if (active) {
        setHistory(createInitialHistory(initial));
        setHydrated(true);
      }
    })();

    const handleFlush = () => {
      if (!lockedVaultRecord) {
        void flushPendingWorkspaceSave();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && !lockedVaultRecord) {
        void flushPendingWorkspaceSave();
      }
    };
    window.addEventListener('pagehide', handleFlush);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      window.removeEventListener('pagehide', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Debounced persist to IndexedDB on state transitions (never while vault is locked)
  useEffect(() => {
    if (!hydrated || lockedVaultRecord) return;
    scheduleWorkspaceSave(state);
  }, [state, hydrated, lockedVaultRecord]);

  // Reload cover blob whenever coverImageId changes (e.g., after restore/undo)
  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    const id = state.personalization.coverImageId;
    if (!id) {
      setCoverBlob(null);
      return;
    }
    void loadMediaBlob(id).then((blob) => {
      if (active) setCoverBlob(blob);
    });
    return () => {
      active = false;
    };
  }, [state.personalization.coverImageId, hydrated]);

  // Atomic state commit helper
  const mutate = useCallback(
    (label: string, updater: (prev: WorkspaceState) => WorkspaceState) => {
      setHistory((prev) => commitStateChange(prev, label, updater));
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => undoState(prev));
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => redoState(prev));
  }, []);

  // Global keyboard shortcuts: Cmd/Ctrl+K (Search), Cmd/Ctrl+Z (Undo/Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      const inEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if (inEditable) return;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const onPaste = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if (inEditable) return;
      const text = e.clipboardData?.getData('text/plain')?.trim();
      if (text && (text.startsWith('{') || text.startsWith('```'))) {
        e.preventDefault();
        setAiModalState({ open: true, tab: 'paste', initialJson: text });
      }
    };
    window.addEventListener('paste', onPaste);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, [handleUndo, handleRedo]);

  // Focus Timer 1s tick
  useEffect(() => {
    if (!focusSession) return;
    const timer = setInterval(() => {
      setFocusSession((prev) => {
        if (!prev) return null;
        if (prev.phase === 'reset') {
          if (prev.resetRemainingSeconds <= 1) {
            return {
              ...prev,
              phase: 'active',
              resetRemainingSeconds: 0,
              startedAtMs: Date.now(),
            };
          }
          return {
            ...prev,
            resetRemainingSeconds: prev.resetRemainingSeconds - 1,
          };
        }
        return {
          ...prev,
          elapsedSeconds: prev.elapsedSeconds + 1,
        };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [focusSession !== null]);

  // Live Clean Time Scarcity Engine calculations
  const todayKey = useMemo(() => formatDateKey(new Date()), []);
  const weekStartKey = useMemo(() => getWeekStartKey(todayKey), [todayKey]);

  const todayBudget = useMemo(
    () =>
      calculateDayBudget(
        todayKey,
        state.sleepConfig,
        state.routines,
        state.holidays,
        state.blocks
      ),
    [todayKey, state.sleepConfig, state.routines, state.holidays, state.blocks]
  );

  const weekBudget = useMemo(
    () =>
      calculateWeekBudget(
        weekStartKey,
        state.sleepConfig,
        state.routines,
        state.holidays,
        state.blocks
      ),
    [weekStartKey, state.sleepConfig, state.routines, state.holidays, state.blocks]
  );

  // Focus Session handlers
  const activeFocusBlock = useMemo(
    () =>
      focusSession
        ? state.blocks.find((b) => b.id === focusSession.blockId) ?? null
        : null,
    [focusSession, state.blocks]
  );

  const activeFocusGoal = useMemo(
    () =>
      activeFocusBlock?.goalId
        ? state.goals.find((g) => g.id === activeFocusBlock.goalId) ?? null
        : null,
    [activeFocusBlock, state.goals]
  );

  const handleStartFocus = (block: CalendarBlock, withReset: boolean) => {
    const now = new Date();
    const currentMinute = now.getHours() * 60 + now.getMinutes();
    setCustomizeMode(false); // Guardrail: hide workspace customization during active work
    setFocusSession({
      blockId: block.id,
      phase: withReset ? 'reset' : 'active',
      resetRemainingSeconds: withReset ? RESET_COUNTDOWN_SECONDS : 0,
      elapsedSeconds: 0,
      startedAtMs: Date.now(),
      actualStartMinute: block.startMinute || currentMinute,
    });
    mutate('Start focus block', (prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) =>
        b.id === block.id ? { ...b, status: 'in_progress' } : b
      ),
    }));
  };

  const finishFocusSession = (
    outcome: 'completed' | 'abandoned',
    quitReason?: string
  ) => {
    if (!focusSession || !activeFocusBlock) return;
    const plannedMinutes = Math.max(
      15,
      activeFocusBlock.plannedEndMinute - activeFocusBlock.plannedStartMinute
    );
    const actualMinutes =
      outcome === 'completed'
        ? Math.max(
            Math.round(focusSession.elapsedSeconds / 60),
            Math.min(plannedMinutes, Math.max(15, Math.round(focusSession.elapsedSeconds / 60) || plannedMinutes))
          )
        : Math.max(1, Math.round(focusSession.elapsedSeconds / 60));

    const actualStart = activeFocusBlock.startMinute;
    const actualEnd = Math.min(1440, actualStart + Math.max(15, actualMinutes));

    const newLog: SessionLog = {
      id: generateId('log'),
      blockId: activeFocusBlock.id,
      goalId: activeFocusBlock.goalId,
      taskId: activeFocusBlock.taskId,
      title: activeFocusBlock.title,
      date: activeFocusBlock.date,
      actualStartMinute: actualStart,
      actualEndMinute: actualEnd,
      plannedMinutes,
      actualMinutes,
      outcome,
      quitReason,
      loggedAt: new Date().toISOString(),
    };

    mutate(
      outcome === 'completed' ? 'Complete focus session' : 'Log early exit',
      (prev) => ({
        ...prev,
        blocks: prev.blocks.map((b) =>
          b.id === activeFocusBlock.id
            ? {
                ...b,
                status: outcome,
                endMinute: outcome === 'abandoned' ? actualEnd : b.endMinute,
              }
            : b
        ),
        tasks:
          outcome === 'completed' && activeFocusBlock.taskId
            ? prev.tasks.map((t) =>
                t.id === activeFocusBlock.taskId ? { ...t, completed: true } : t
              )
            : prev.tasks,
        sessionLogs: [newLog, ...prev.sessionLogs],
      })
    );

    setQuitTaxOpen(false);
    setFocusSession(null);
  };

  // Domain mutation handlers
  const handleCreateBlock = (block: CalendarBlock) => {
    mutate(`Schedule "${block.title}"`, (prev) => ({
      ...prev,
      blocks: [...prev.blocks, block],
    }));
  };

  const handleUpdateBlock = (block: CalendarBlock) => {
    mutate(`Update "${block.title}"`, (prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) => (b.id === block.id ? block : b)),
    }));
  };

  const handleDeleteBlock = (blockId: string) => {
    mutate('Delete calendar block', (prev) => ({
      ...prev,
      blocks: prev.blocks.filter((b) => b.id !== blockId),
    }));
  };

  const handleAddGoal = (goal: Goal) => {
    mutate(`Create goal "${goal.title}"`, (prev) => ({
      ...prev,
      goals: [...prev.goals, goal],
    }));
  };

  const handleDeleteGoal = (goalId: string) => {
    mutate('Delete goal', (prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== goalId),
      tasks: prev.tasks.filter((t) => t.goalId !== goalId),
    }));
  };

  const handleAddTask = (task: TaskItem) => {
    mutate(`Add task "${task.title}"`, (prev) => ({
      ...prev,
      tasks: [...prev.tasks, task],
    }));
  };

  const handleUpdateTask = (task: TaskItem) => {
    mutate(`Update task "${task.title}"`, (prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === task.id ? task : t)),
    }));
  };

  const handleToggleTask = (taskId: string, dateKey?: string) => {
    mutate('Toggle task completion', (prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => {
        if (t.id !== taskId) return t;
        if (t.taskKind === 'routine' && dateKey) {
          const existing = t.completedDates ?? [];
          const hasDate = existing.includes(dateKey);
          const nextDates = hasDate
            ? existing.filter((d) => d !== dateKey)
            : [...existing, dateKey];
          return { ...t, completedDates: nextDates };
        }
        return { ...t, completed: !t.completed };
      }),
    }));
  };

  const handleDeleteTaskCascade = (taskIds: Set<string>) => {
    mutate('Delete task subtree', (prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => !taskIds.has(t.id)),
    }));
  };

  const handleQuickScheduleTask = (
    task: TaskItem,
    goal: Goal | null,
    dateKey?: string
  ) => {
    const targetDate = dateKey ?? selectedDate;
    const start = Math.max(state.sleepConfig.wakeMinute, 540);
    const est = task.estimatedMinutes ?? 60;
    const duration = Math.max(15, Math.min(240, Math.round(est / 15) * 15));
    const end = Math.min(1440, start + duration);
    const block: CalendarBlock = {
      id: generateId('blk'),
      title: task.title,
      date: targetDate,
      startMinute: start,
      endMinute: end,
      goalId: goal?.id ?? null,
      taskId: task.id,
      color: goal?.color ?? 'blue',
      plannedDate: targetDate,
      plannedStartMinute: start,
      plannedEndMinute: end,
      status: 'planned',
    };
    handleCreateBlock(block);
    setSelectedDate(targetDate);
    setActiveTab('calendar');
  };

  const handleAddNote = (note: QuickNote) => {
    mutate(`Create note "${note.title}"`, (prev) => ({
      ...prev,
      notes: [note, ...prev.notes],
    }));
  };

  const handleUpdateNote = (note: QuickNote) => {
    mutate(`Update note "${note.title}"`, (prev) => ({
      ...prev,
      notes: prev.notes.map((n) => (n.id === note.id ? note : n)),
    }));
  };

  const handleDeleteNote = (noteId: string) => {
    mutate('Delete note', (prev) => ({
      ...prev,
      notes: prev.notes.filter((n) => n.id !== noteId),
    }));
  };

  const handleUpdateSleepConfig = (sleepConfig: SleepConfig) => {
    mutate('Update sleep baseline', (prev) => ({
      ...prev,
      sleepConfig,
    }));
  };

  const handleAddRoutine = (routine: RoutineBlock) => {
    mutate(`Add routine "${routine.label}"`, (prev) => ({
      ...prev,
      routines: [...prev.routines, routine],
    }));
  };

  const handleUpdateRoutine = (routine: RoutineBlock) => {
    mutate(`Update routine "${routine.label}"`, (prev) => ({
      ...prev,
      routines: prev.routines.map((r) => (r.id === routine.id ? routine : r)),
    }));
  };

  const handleToggleRoutine = (routineId: string) => {
    mutate('Toggle routine', (prev) => ({
      ...prev,
      routines: prev.routines.map((r) =>
        r.id === routineId ? { ...r, enabled: !r.enabled } : r
      ),
    }));
  };

  const handleDeleteRoutine = (routineId: string) => {
    mutate('Delete routine', (prev) => ({
      ...prev,
      routines: prev.routines.filter((r) => r.id !== routineId),
    }));
  };

  const handleAddHoliday = (holiday: HolidayException) => {
    mutate(`Add holiday "${holiday.label}"`, (prev) => ({
      ...prev,
      holidays: [...prev.holidays, holiday],
    }));
  };

  const handleDeleteHoliday = (holidayId: string) => {
    mutate('Delete holiday exception', (prev) => ({
      ...prev,
      holidays: prev.holidays.filter((h) => h.id !== holidayId),
    }));
  };

  const handleUpdatePersonalization = (
    personalization: PersonalizationConfig
  ) => {
    mutate('Update workspace personalization', (prev) => ({
      ...prev,
      personalization,
    }));
  };

  const handleApplyAiDiff = (diff: AiDiffSummary) => {
    mutate(diff.summary, (prev) => applyAiCommandDiff(prev, diff));
  };

  const handleRestoreBackupState = async (
    nextState: WorkspaceState,
    label: string
  ) => {
    mutate(label, () => nextState);
    await saveWorkspaceStateImmediate(nextState);
  };

  const handleLockWorkspace = async () => {
    await lockWorkspaceWithActiveAccount(state);
    const locked = await loadEncryptedLocalVault();
    // Replace active React state in RAM with empty seed shell so zero plaintext remains in memory
    setHistory(createInitialHistory(createSeedWorkspaceState()));
    setFocusSession(null);
    setCoverBlob(null);
    if (locked) {
      setLockedVaultRecord(locked);
    }
  };

  const handleUnlockedWorkspace = (nextState: WorkspaceState) => {
    setHistory(createInitialHistory(nextState));
    setLockedVaultRecord(null);
  };

  const handleEraseLockedVault = async () => {
    await clearEncryptedLocalVault();
    const initial = createSeedWorkspaceState();
    await saveWorkspaceStateImmediate(initial);
    setHistory(createInitialHistory(initial));
    setLockedVaultRecord(null);
  };

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'calendar',
      label: 'Calendar',
      icon: <Calendar className="w-4 h-4" />,
    },
    {
      id: 'goals',
      label: 'Goals',
      icon: <FolderTree className="w-4 h-4" />,
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: <CheckSquare className="w-4 h-4" />,
    },
    {
      id: 'notes',
      label: 'Quick Notes',
      icon: <StickyNote className="w-4 h-4" />,
    },
    {
      id: 'routines',
      label: 'Routines & Sleep',
      icon: <SlidersHorizontal className="w-4 h-4" />,
    },
    {
      id: 'backup',
      label: 'Backup & Sync',
      icon: <HardDriveDownload className="w-4 h-4" />,
    },
  ];

  const workspaceAccent = ACCENT_COLORS[state.personalization.accentColor];

  if (lockedVaultRecord) {
    return (
      <VaultLockScreen
        lockedRecord={lockedVaultRecord}
        onUnlocked={(nextState) => handleUnlockedWorkspace(nextState)}
        onEraseLockedVault={handleEraseLockedVault}
      />
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-slate-50 dark:bg-[#121214] text-slate-900 dark:text-zinc-100">
      {/* Top Bar: Brand + Live Clean Time Scarcity Meter + Primary Quick Actions */}
      <header className="h-14 px-3 sm:px-4 lg:px-5 bg-white dark:bg-[#18181b] border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 sm:gap-4 shrink-0 z-30">
        {/* Zone 1: Brand + Mobile Menu */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="lg:hidden p-1.5 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
          >
            {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className="flex items-center gap-2 text-left whitespace-nowrap shrink-0"
          >
            <span
              aria-hidden="true"
              className={`w-2.5 h-2.5 rounded-xs ${workspaceAccent.swatch}`}
            />
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-100">
              Meridian
            </span>
          </button>
        </div>

        {/* Zone 2: Live Clean Time Scarcity Meter (Prominent, Tabular, Unboxed) */}
        <div
          data-testid="clean-time-meter"
          aria-label="Clean Time budget remaining"
          className="flex items-center gap-3 sm:gap-4 text-xs min-w-0"
        >
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 shrink-0 hidden sm:inline" />
            <span className="text-slate-500 dark:text-zinc-400 sm:hidden">Clean</span>
            <span className="text-slate-500 dark:text-zinc-400 hidden sm:inline">
              Clean Time Today
            </span>
            <strong
              data-testid="clean-time-today"
              className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-900 dark:text-zinc-100"
            >
              {formatDurationCompact(todayBudget.cleanTimeMinutes)}
            </strong>
          </div>

          <span
            aria-hidden="true"
            className="text-slate-300 dark:text-zinc-700 hidden md:inline"
          >
            ·
          </span>

          <div className="hidden md:flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-slate-500 dark:text-zinc-400">This Week</span>
            <strong
              data-testid="clean-time-week"
              className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-zinc-100"
            >
              {formatDurationCompact(weekBudget.cleanTimeMinutes)}
            </strong>
          </div>

          {todayBudget.isHoliday && (
            <span className="hidden xl:inline text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
              · Holiday Active ({todayBudget.holidayLabel})
            </span>
          )}
        </div>

        {/* Zone 3: Search + Theme Toggle + Undo/Redo + Account/Lock + AI Command Drop */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search workspace (Cmd+K)"
            className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-500 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Search</span>
            <kbd className="hidden md:inline font-mono text-[10px] text-slate-400 dark:text-zinc-500">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            data-testid="theme-toggle"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            aria-label={
              theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
            }
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-1.5 text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors shrink-0"
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
          </button>

          <div className="hidden sm:flex items-center border border-slate-200 dark:border-zinc-700 rounded-lg overflow-hidden">
            <button
              type="button"
              disabled={history.past.length === 0}
              onClick={handleUndo}
              aria-label="Undo last action"
              title={
                history.past.length > 0
                  ? `Undo: ${history.past[history.past.length - 1].label}`
                  : 'Nothing to undo'
              }
              className="p-1.5 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:text-slate-300 dark:disabled:text-zinc-600 transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={history.future.length === 0}
              onClick={handleRedo}
              aria-label="Redo action"
              title={
                history.future.length > 0
                  ? `Redo: ${history.future[0].label}`
                  : 'Nothing to redo'
              }
              className="p-1.5 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:text-slate-300 dark:disabled:text-zinc-600 border-l border-slate-200 dark:border-zinc-700 transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {vaultSession ? (
            <button
              type="button"
              data-testid="header-lock-vault"
              onClick={() => void handleLockWorkspace()}
              aria-label={`Lock encrypted vault (@${vaultSession.username})`}
              title={`Encrypt & lock device vault (@${vaultSession.username})`}
              className="inline-flex items-center gap-1.5 p-1.5 md:px-2.5 md:py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/70 border border-amber-200 dark:border-amber-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Lock Vault</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="header-account-signin"
              onClick={() => setActiveTab('backup')}
              aria-label="Open encrypted account sign in"
              title="Sign in or create an encrypted account"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Account</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setAiModalState({ open: true, tab: 'paste' })}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white ${workspaceAccent.buttonBg} ${workspaceAccent.buttonHover} rounded-lg transition-colors whitespace-nowrap`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">AI Drop</span>
          </button>
        </div>
      </header>

      {/* Active Focus Execution Bar (when running) */}
      {focusSession && activeFocusBlock && (
        <FocusBar
          session={focusSession}
          block={activeFocusBlock}
          goal={activeFocusGoal}
          onSkipReset={() =>
            setFocusSession((prev) =>
              prev
                ? {
                    ...prev,
                    phase: 'active',
                    resetRemainingSeconds: 0,
                    startedAtMs: Date.now(),
                  }
                : null
            )
          }
          onComplete={() => finishFocusSession('completed')}
          onRequestEndEarly={() => setQuitTaxOpen(true)}
        />
      )}

      {/* Optional Guardrailed Personalization Cover Banner & Motto */}
      {state.personalization.showCoverBanner && coverUrl && !focusSession && (
        <div className="relative h-28 w-full shrink-0 overflow-hidden border-b border-slate-200 dark:border-zinc-800 bg-slate-900">
          <img
            src={coverUrl}
            alt="Personal workspace mood cover"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-end px-6 py-3">
            {state.personalization.motto && (
              <p className="text-sm font-medium text-white tracking-tight">
                {state.personalization.motto}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Guardrailed Personalization Panel (only visible when explicitly toggled on) */}
      {customizeMode && !focusSession && (
        <PersonalizationPanel
          config={state.personalization}
          coverPreviewUrl={coverUrl}
          onUpdateConfig={handleUpdatePersonalization}
          onCoverBlobChanged={setCoverBlob}
          onClose={() => setCustomizeMode(false)}
        />
      )}

      {/* Main Workspace Split: Left Sidebar + Primary Viewport */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Desktop Sidebar & Mobile Drawer */}
        <aside
          aria-label="Workspace navigation"
          className={`${
            mobileNavOpen
              ? 'fixed inset-y-14 left-0 z-40 flex shadow-xl'
              : 'hidden lg:flex'
          } flex-col w-60 shrink-0 bg-white dark:bg-[#18181b] border-r border-slate-200 dark:border-zinc-800 justify-between`}
        >
          <div className="p-3 space-y-1 overflow-y-auto">
            <nav className="space-y-0.5">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Clean Time Breakdown Formula Summary */}
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-zinc-800 px-3 space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                Today&apos;s Budget
              </div>
              <dl className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-zinc-400">Waking</dt>
                  <dd className="font-mono tabular-nums text-slate-800 dark:text-zinc-200">
                    {formatDurationCompact(todayBudget.wakingMinutes)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-zinc-400">Routines</dt>
                  <dd className="font-mono tabular-nums text-slate-600 dark:text-zinc-400">
                    -{formatDurationCompact(todayBudget.routineMinutes)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-zinc-400">Goal Blocks</dt>
                  <dd className="font-mono tabular-nums text-slate-800 dark:text-zinc-200">
                    -{formatDurationCompact(todayBudget.scheduledGoalMinutes)}
                  </dd>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-zinc-800 font-semibold">
                  <dt className="text-slate-900 dark:text-zinc-100">Clean Time</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                    {formatDurationCompact(todayBudget.cleanTimeMinutes)}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Subtle North-Star Motto (when no cover banner is open) */}
            {state.personalization.motto &&
              !(state.personalization.showCoverBanner && coverUrl) && (
                <div className="mt-4 pt-4 border-t border-slate-200 dark:border-zinc-800 px-3">
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed italic">
                    &ldquo;{state.personalization.motto}&rdquo;
                  </p>
                </div>
              )}
          </div>

          {/* Bottom Sidebar Controls: AI Prompt + Guardrailed Customize Toggle */}
          <div className="p-3 border-t border-slate-200 dark:border-zinc-800 space-y-1.5 bg-slate-50/50 dark:bg-zinc-900/40">
            <button
              type="button"
              onClick={() => {
                setAiModalState({ open: true, tab: 'prompt' });
                setMobileNavOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 border border-transparent hover:border-slate-200 dark:hover:border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileCode2 className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
              Copy AI Prompt
            </button>

            <button
              type="button"
              disabled={focusSession !== null}
              onClick={() => {
                setCustomizeMode((v) => !v);
                setMobileNavOpen(false);
              }}
              aria-pressed={customizeMode}
              title={
                focusSession
                  ? 'Customization is locked during active focus blocks'
                  : 'Toggle workspace customization controls'
              }
              className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                customizeMode
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                  : 'text-slate-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 border-transparent hover:border-slate-200 dark:hover:border-zinc-700 disabled:opacity-40'
              }`}
            >
              <Paintbrush className="w-3.5 h-3.5" />
              Customize Workspace
            </button>
          </div>
        </aside>

        {/* Primary Content Viewport */}
        <main className="flex-1 min-w-0 min-h-0 overflow-hidden">
          {activeTab === 'calendar' && (
            <CalendarView
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              sleepConfig={state.sleepConfig}
              routines={state.routines}
              holidays={state.holidays}
              goals={state.goals}
              tasks={state.tasks}
              blocks={state.blocks}
              activeFocusBlockId={focusSession?.blockId ?? null}
              onCreateBlock={handleCreateBlock}
              onUpdateBlock={handleUpdateBlock}
              onDeleteBlock={handleDeleteBlock}
              onStartFocus={handleStartFocus}
              onAddTask={handleAddTask}
              onToggleTask={handleToggleTask}
            />
          )}

          {activeTab === 'goals' && (
            <GoalsTreeView
              goals={state.goals}
              tasks={state.tasks}
              onAddGoal={handleAddGoal}
              onDeleteGoal={handleDeleteGoal}
              onAddTask={handleAddTask}
              onToggleTask={handleToggleTask}
              onDeleteTaskCascade={handleDeleteTaskCascade}
              onQuickScheduleTask={handleQuickScheduleTask}
            />
          )}

          {activeTab === 'tasks' && (
            <TasksView
              goals={state.goals}
              tasks={state.tasks}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              onAddTask={handleAddTask}
              onUpdateTask={handleUpdateTask}
              onToggleTask={handleToggleTask}
              onDeleteTaskCascade={handleDeleteTaskCascade}
              onQuickScheduleTask={handleQuickScheduleTask}
            />
          )}

          {activeTab === 'notes' && (
            <NotesView
              notes={state.notes}
              onAddNote={handleAddNote}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
            />
          )}

          {activeTab === 'routines' && (
            <RoutinesView
              sleepConfig={state.sleepConfig}
              routines={state.routines}
              holidays={state.holidays}
              onUpdateSleepConfig={handleUpdateSleepConfig}
              onAddRoutine={handleAddRoutine}
              onUpdateRoutine={handleUpdateRoutine}
              onToggleRoutine={handleToggleRoutine}
              onDeleteRoutine={handleDeleteRoutine}
              onAddHoliday={handleAddHoliday}
              onDeleteHoliday={handleDeleteHoliday}
            />
          )}

          {activeTab === 'backup' && (
            <BackupSyncView
              state={state}
              onRestoreState={handleRestoreBackupState}
              onLockWorkspace={handleLockWorkspace}
            />
          )}
        </main>
      </div>

      {/* Global Search Modal (Cmd/Ctrl+K) */}
      {searchOpen && (
        <GlobalSearchModal
          state={state}
          onClose={() => setSearchOpen(false)}
          onNavigate={(tab, dateKey) => {
            setActiveTab(tab);
            if (dateKey) setSelectedDate(dateKey);
          }}
        />
      )}

      {/* AI Command Drop Modal */}
      {aiModalState.open && (
        <AiCommandModal
          state={state}
          initialTab={aiModalState.tab}
          initialJson={aiModalState.initialJson}
          onClose={() =>
            setAiModalState((prev) => ({
              ...prev,
              open: false,
              initialJson: undefined,
            }))
          }
          onApplyDiff={handleApplyAiDiff}
        />
      )}

      {/* Quit-Tax Early-Exit Friction Modal */}
      {quitTaxOpen && focusSession && activeFocusBlock && (
        <QuitTaxModal
          blockTitle={activeFocusBlock.title}
          elapsedSeconds={focusSession.elapsedSeconds}
          onResume={() => setQuitTaxOpen(false)}
          onConfirmQuit={(reason) => finishFocusSession('abandoned', reason)}
        />
      )}
    </div>
  );
}
