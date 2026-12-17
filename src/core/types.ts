export type AccentColor =
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'rose'
  | 'teal';

export type PriorityLevel = 'high' | 'medium' | 'low';

export type NoteColor =
  | 'white'
  | 'slate'
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'rose';

export interface SleepConfig {
  sleepTargetHours: number; // e.g., 7, 8, 9, 10
  wakeMinute: number; // minutes from midnight, e.g., 420 (07:00)
  sleepMinute: number; // minutes from midnight, e.g., 1380 (23:00)
}

export type DayOfWeekKey = '0' | '1' | '2' | '3' | '4' | '5' | '6';

export interface RoutineDayTime {
  startMinute: number; // 0..1439
  endMinute: number; // 1..1440
}

export interface RoutineBlock {
  id: string;
  label: string;
  daysOfWeek: number[]; // 0 = Sun, 1 = Mon, ... 6 = Sat
  startMinute: number; // 0..1439
  endMinute: number; // 1..1440 (can be > startMinute; if < startMinute wraps midnight)
  dayTimes?: Partial<Record<DayOfWeekKey, RoutineDayTime>> | null;
  enabled: boolean;
}

export interface HolidayException {
  id: string;
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive)
}

export interface Goal {
  id: string;
  title: string;
  description: string;
  targetDate: string; // YYYY-MM-DD
  color: AccentColor;
  priority: PriorityLevel;
  estimatedMinutes?: number | null;
  archived: boolean;
  createdAt: string;
}

export interface TaskDayVariant {
  title?: string;
  estimatedMinutes?: number | null;
}

export interface TaskItem {
  id: string;
  goalId: string | null; // null = standalone or daily routine task not tied to a Goal
  parentId: string | null; // null = root task; otherwise nested subtask at arbitrary depth
  title: string;
  estimatedMinutes?: number | null;
  completed: boolean;
  taskKind?: 'once' | 'routine';
  dueDate?: string | null; // optional YYYY-MM-DD for one-off tasks
  recurrenceDays?: number[] | null; // 0=Sun..6=Sat for routine tasks
  completedDates?: string[]; // YYYY-MM-DD dates marked done for routine tasks
  dayVariants?: Partial<Record<DayOfWeekKey, TaskDayVariant>> | null;
  order: number;
  createdAt: string;
}

export interface CalendarBlock {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startMinute: number; // 0..1425 (15-min snapped)
  endMinute: number; // 15..1440
  goalId: string | null;
  taskId: string | null;
  color: AccentColor;
  // Snapshot of original plan for Plan-vs-Reality ghost overlay
  plannedDate: string;
  plannedStartMinute: number;
  plannedEndMinute: number;
  status: 'planned' | 'in_progress' | 'completed' | 'abandoned';
  notes?: string;
}

export interface SessionLog {
  id: string;
  blockId: string;
  goalId: string | null;
  taskId: string | null;
  title: string;
  date: string; // YYYY-MM-DD
  actualStartMinute: number;
  actualEndMinute: number;
  plannedMinutes: number;
  actualMinutes: number;
  outcome: 'completed' | 'abandoned';
  quitReason?: string;
  loggedAt: string;
}

export interface QuickNote {
  id: string;
  title: string;
  content: string; // Safe Markdown bullets and `- [ ]` / `- [x]` interactive checklists
  color: NoteColor;
  pinned: boolean;
  updatedAt: string;
}

export interface PersonalizationConfig {
  motto: string;
  accentColor: AccentColor;
  coverImageId: string | null;
  showCoverBanner: boolean;
}

export interface WorkspaceState {
  schemaVersion: number;
  sleepConfig: SleepConfig;
  routines: RoutineBlock[];
  holidays: HolidayException[];
  goals: Goal[];
  tasks: TaskItem[];
  blocks: CalendarBlock[];
  sessionLogs: SessionLog[];
  notes: QuickNote[];
  personalization: PersonalizationConfig;
}

export interface EncodedBackupImage {
  id: string;
  mimeType: 'image/webp';
  base64: string;
}

export interface BackupBundle {
  schemaVersion: number;
  exportedAt: string;
  sha256Checksum: string;
  data: WorkspaceState;
  images: EncodedBackupImage[];
}

export interface RollbackSnapshot {
  savedAt: string;
  reason: string;
  state: WorkspaceState;
}

export interface DriveSyncMeta {
  lastSyncedAt: string | null;
  fileId: string | null;
  fileName: string | null;
}

export interface AiNestedTaskInput {
  title: string;
  estimatedMinutes?: number | null;
  completed?: boolean;
  subtasks?: AiNestedTaskInput[];
}

export interface AiCommandPayload {
  summary?: string;
  goals?: Array<{
    title: string;
    description?: string;
    targetDate: string;
    color?: AccentColor;
    priority?: PriorityLevel;
    estimatedMinutes?: number | null;
    tasks?: AiNestedTaskInput[];
  }>;
  tasks?: Array<{
    goalTitle?: string;
    goalId?: string;
    title: string;
    estimatedMinutes?: number | null;
    taskKind?: 'once' | 'routine';
    dueDate?: string | null;
    recurrenceDays?: number[] | null;
    dayVariants?: Partial<Record<DayOfWeekKey, TaskDayVariant>> | null;
    subtasks?: AiNestedTaskInput[];
  }>;
  blocks?: Array<{
    title: string;
    date: string;
    startTime: string; // HH:MM
    endTime: string; // HH:MM
    goalTitle?: string;
    goalId?: string;
    color?: AccentColor;
  }>;
  holidays?: Array<{
    label: string;
    startDate: string;
    endDate?: string;
  }>;
  routines?: Array<{
    label: string;
    daysOfWeek: number[];
    startTime: string; // HH:MM
    endTime: string; // HH:MM
  }>;
  notes?: Array<{
    title: string;
    content: string;
    color?: NoteColor;
    pinned?: boolean;
  }>;
}

export interface ActiveFocusSession {
  blockId: string;
  phase: 'reset' | 'active';
  resetRemainingSeconds: number;
  elapsedSeconds: number;
  startedAtMs: number;
  actualStartMinute: number;
}

export type WorkspaceTab =
  | 'calendar'
  | 'goals'
  | 'tasks'
  | 'notes'
  | 'routines'
  | 'backup';
