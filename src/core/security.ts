import { z } from 'zod';
import type {
  AiCommandPayload,
  AiNestedTaskInput,
  BackupBundle,
  WorkspaceState,
} from './types';

z.config({ jitless: true });

export const CURRENT_SCHEMA_VERSION = 1;
export const MAX_IMAGE_RAW_BYTES = 5 * 1024 * 1024; // 5 MB raw upload cap
export const MAX_JSON_PAYLOAD_BYTES = 15 * 1024 * 1024; // 15 MB backup cap
const MAX_RECURSION_DEPTH = 24;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively clones plain JSON data while stripping prototype-pollution keys
 * (`__proto__`, `constructor`, `prototype`) and guarding against deep recursion DoS.
 */
export function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > MAX_RECURSION_DEPTH) {
    throw new Error('Payload exceeds maximum allowed nesting depth.');
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      continue;
    }
    clean[key] = stripDangerousKeys((value as Record<string, unknown>)[key], depth + 1);
  }
  return clean;
}

export function safeJsonParse(raw: string): unknown {
  if (typeof raw !== 'string') {
    throw new Error('Input must be a JSON string.');
  }
  if (raw.length > MAX_JSON_PAYLOAD_BYTES) {
    throw new Error('JSON payload exceeds maximum allowed size.');
  }
  const parsed: unknown = JSON.parse(raw);
  return stripDangerousKeys(parsed);
}

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/;
const ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;

const AccentColorSchema = z.enum([
  'blue',
  'emerald',
  'amber',
  'violet',
  'rose',
  'teal',
]);

const PrioritySchema = z.enum(['high', 'medium', 'low']);

const NoteColorSchema = z.enum([
  'white',
  'slate',
  'amber',
  'emerald',
  'sky',
  'rose',
]);

const DateKeySchema = z
  .string()
  .regex(DATE_KEY_REGEX, 'Expected YYYY-MM-DD date format')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, 'Invalid calendar date');

export const SleepConfigSchema = z
  .object({
    sleepTargetHours: z.number().min(4).max(14),
    wakeMinute: z.number().int().min(0).max(1439),
    sleepMinute: z.number().int().min(0).max(1439),
  })
  .strict();

const RoutineDayTimeSchema = z
  .object({
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
  })
  .strict();

const DayOfWeekKeyRecord = <T extends z.ZodTypeAny>(valSchema: T) =>
  z
    .object({
      '0': valSchema.optional(),
      '1': valSchema.optional(),
      '2': valSchema.optional(),
      '3': valSchema.optional(),
      '4': valSchema.optional(),
      '5': valSchema.optional(),
      '6': valSchema.optional(),
    })
    .strict();

export const RoutineBlockSchema = z
  .object({
    id: z.string().regex(ID_REGEX),
    label: z.string().trim().min(1).max(100),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    dayTimes: DayOfWeekKeyRecord(RoutineDayTimeSchema).nullable().optional(),
    enabled: z.boolean(),
  })
  .strict();

export const HolidayExceptionSchema = z
  .object({
    id: z.string().regex(ID_REGEX),
    label: z.string().trim().min(1).max(100),
    startDate: DateKeySchema,
    endDate: DateKeySchema,
  })
  .strict()
  .refine((h) => h.endDate >= h.startDate, {
    message: 'Holiday endDate must be on or after startDate',
  });

export const GoalSchema = z
  .object({
    id: z.string().regex(ID_REGEX),
    title: z.string().trim().min(1).max(140),
    description: z.string().max(600),
    targetDate: DateKeySchema,
    color: AccentColorSchema,
    priority: PrioritySchema,
    estimatedMinutes: z.number().int().min(5).max(60000).nullable().optional(),
    archived: z.boolean(),
    createdAt: z.string().max(64),
  })
  .strict();

const TaskDayVariantSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    estimatedMinutes: z.number().int().min(5).max(1440).nullable().optional(),
  })
  .strict();

export const TaskItemSchema = z
  .object({
    id: z.string().regex(ID_REGEX),
    goalId: z.string().regex(ID_REGEX).nullable(),
    parentId: z.string().regex(ID_REGEX).nullable(),
    title: z.string().trim().min(1).max(200),
    estimatedMinutes: z.number().int().min(5).max(1440).nullable().optional(),
    completed: z.boolean(),
    taskKind: z.enum(['once', 'routine']).optional(),
    dueDate: DateKeySchema.nullable().optional(),
    recurrenceDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).nullable().optional(),
    completedDates: z.array(DateKeySchema).max(400).optional(),
    dayVariants: DayOfWeekKeyRecord(TaskDayVariantSchema).nullable().optional(),
    order: z.number().int().min(0).max(100000),
    createdAt: z.string().max(64),
  })
  .strict();

export const CalendarBlockSchema = z
  .object({
    id: z.string().regex(ID_REGEX),
    title: z.string().trim().min(1).max(160),
    date: DateKeySchema,
    startMinute: z.number().int().min(0).max(1425),
    endMinute: z.number().int().min(15).max(1440),
    goalId: z.string().regex(ID_REGEX).nullable(),
    taskId: z.string().regex(ID_REGEX).nullable(),
    color: AccentColorSchema,
    plannedDate: DateKeySchema,
    plannedStartMinute: z.number().int().min(0).max(1425),
    plannedEndMinute: z.number().int().min(15).max(1440),
    status: z.enum(['planned', 'in_progress', 'completed', 'abandoned']),
    notes: z.string().max(1000).optional(),
  })
  .strict()
  .refine((b) => b.endMinute > b.startMinute, {
    message: 'Block endMinute must be greater than startMinute',
  });

export const SessionLogSchema = z
  .object({
    id: z.string().regex(ID_REGEX),
    blockId: z.string().regex(ID_REGEX),
    goalId: z.string().regex(ID_REGEX).nullable(),
    taskId: z.string().regex(ID_REGEX).nullable(),
    title: z.string().trim().min(1).max(160),
    date: DateKeySchema,
    actualStartMinute: z.number().int().min(0).max(1439),
    actualEndMinute: z.number().int().min(1).max(1440),
    plannedMinutes: z.number().int().min(1).max(1440),
    actualMinutes: z.number().int().min(0).max(1440),
    outcome: z.enum(['completed', 'abandoned']),
    quitReason: z.string().max(1000).optional(),
    loggedAt: z.string().max(64),
  })
  .strict();

export const QuickNoteSchema = z
  .object({
    id: z.string().regex(ID_REGEX),
    title: z.string().max(140),
    content: z.string().max(10000),
    color: NoteColorSchema,
    pinned: z.boolean(),
    updatedAt: z.string().max(64),
  })
  .strict();

export const PersonalizationConfigSchema = z
  .object({
    motto: z.string().max(200),
    accentColor: AccentColorSchema,
    coverImageId: z.string().regex(ID_REGEX).nullable(),
    showCoverBanner: z.boolean(),
  })
  .strict();

export const WorkspaceStateSchema: z.ZodType<WorkspaceState> = z
  .object({
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    sleepConfig: SleepConfigSchema,
    routines: z.array(RoutineBlockSchema).max(60),
    holidays: z.array(HolidayExceptionSchema).max(200),
    goals: z.array(GoalSchema).max(200),
    tasks: z.array(TaskItemSchema).max(5000),
    blocks: z.array(CalendarBlockSchema).max(3000),
    sessionLogs: z.array(SessionLogSchema).max(5000),
    notes: z.array(QuickNoteSchema).max(1000),
    personalization: PersonalizationConfigSchema,
  })
  .strict();

export const EncodedBackupImageSchema = z
  .object({
    id: z.string().regex(ID_REGEX),
    mimeType: z.literal('image/webp'),
    base64: z
      .string()
      .min(16)
      .max(4 * 1024 * 1024)
      .regex(/^[A-Za-z0-9+/=]+$/, 'Invalid base64 image payload'),
  })
  .strict();

export const BackupBundleSchema: z.ZodType<BackupBundle> = z
  .object({
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    exportedAt: z.string().max(64),
    sha256Checksum: z.string().regex(/^[a-f0-9]{64}$/, 'Invalid SHA-256 hex checksum'),
    data: WorkspaceStateSchema,
    images: z.array(EncodedBackupImageSchema).max(12),
  })
  .strict();

function createNestedTaskSchema(maxDepth: number): z.ZodType<AiNestedTaskInput> {
  if (maxDepth <= 0) {
    return z
      .object({
        title: z.string().trim().min(1).max(200),
        estimatedMinutes: z.number().int().min(5).max(1440).nullable().optional(),
        completed: z.boolean().optional(),
      })
      .strict();
  }
  return z
    .object({
      title: z.string().trim().min(1).max(200),
      estimatedMinutes: z.number().int().min(5).max(1440).nullable().optional(),
      completed: z.boolean().optional(),
      subtasks: z.array(createNestedTaskSchema(maxDepth - 1)).max(40).optional(),
    })
    .strict();
}

const AiNestedTaskSchema = createNestedTaskSchema(6);

export const AiCommandPayloadSchema: z.ZodType<AiCommandPayload> = z
  .object({
    summary: z.string().max(300).optional(),
    goals: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(140),
            description: z.string().max(600).optional(),
            targetDate: DateKeySchema,
            color: AccentColorSchema.optional(),
            priority: PrioritySchema.optional(),
            estimatedMinutes: z.number().int().min(5).max(60000).nullable().optional(),
            tasks: z.array(AiNestedTaskSchema).max(50).optional(),
          })
          .strict()
      )
      .max(20)
      .optional(),
    tasks: z
      .array(
        z
          .object({
            goalTitle: z.string().trim().min(1).max(140).optional(),
            goalId: z.string().regex(ID_REGEX).optional(),
            title: z.string().trim().min(1).max(200),
            estimatedMinutes: z.number().int().min(5).max(1440).nullable().optional(),
            taskKind: z.enum(['once', 'routine']).optional(),
            dueDate: DateKeySchema.nullable().optional(),
            recurrenceDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).nullable().optional(),
            dayVariants: DayOfWeekKeyRecord(TaskDayVariantSchema).nullable().optional(),
            subtasks: z.array(AiNestedTaskSchema).max(40).optional(),
          })
          .strict()
      )
      .max(100)
      .optional(),
    blocks: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(160),
            date: DateKeySchema,
            startTime: z.string().regex(TIME_HHMM_REGEX, 'Expected HH:MM'),
            endTime: z.string().regex(TIME_HHMM_REGEX, 'Expected HH:MM'),
            goalTitle: z.string().trim().min(1).max(140).optional(),
            goalId: z.string().regex(ID_REGEX).optional(),
            color: AccentColorSchema.optional(),
          })
          .strict()
      )
      .max(100)
      .optional(),
    holidays: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(100),
            startDate: DateKeySchema,
            endDate: DateKeySchema.optional(),
          })
          .strict()
      )
      .max(50)
      .optional(),
    routines: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(100),
            daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
            startTime: z.string().regex(TIME_HHMM_REGEX, 'Expected HH:MM'),
            endTime: z.string().regex(TIME_HHMM_REGEX, 'Expected HH:MM'),
          })
          .strict()
      )
      .max(20)
      .optional(),
    notes: z
      .array(
        z
          .object({
            title: z.string().max(140),
            content: z.string().max(10000),
            color: NoteColorSchema.optional(),
            pinned: z.boolean().optional(),
          })
          .strict()
      )
      .max(50)
      .optional(),
  })
  .strict();

export function parseAndValidateAiCommands(raw: string): AiCommandPayload {
  const cleaned = safeJsonParse(raw);
  return AiCommandPayloadSchema.parse(cleaned);
}

/**
 * Deterministic canonical JSON stringification with sorted object keys
 * so SHA-256 verification is invariant to key serialization order.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJsonStringify(item)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined && !FORBIDDEN_KEYS.has(k))
    .sort();
  return (
    '{' +
    keys
      .map((k) => JSON.stringify(k) + ':' + canonicalJsonStringify(obj[k]))
      .join(',') +
    '}'
  );
}

export async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeBackupChecksum(
  data: WorkspaceState,
  images: BackupBundle['images']
): Promise<string> {
  const canonical = canonicalJsonStringify({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data,
    images,
  });
  return computeSha256Hex(canonical);
}

export async function parseAndVerifyBackupBundle(raw: string): Promise<BackupBundle> {
  const cleaned = safeJsonParse(raw);
  const bundle = BackupBundleSchema.parse(cleaned);
  const expected = await computeBackupChecksum(bundle.data, bundle.images);
  if (expected !== bundle.sha256Checksum) {
    throw new Error(
      'Backup integrity check failed: SHA-256 checksum mismatch (file may be corrupted or tampered).'
    );
  }
  return bundle;
}

export type VerifiedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

/**
 * Inspects exact binary magic bytes to allow ONLY PNG, JPEG, or WebP images.
 * Rejects SVG, HTML, polyglot scripts, empty buffers, or files exceeding MAX_IMAGE_RAW_BYTES.
 */
export function validateImageMagicBytes(bytes: Uint8Array): VerifiedImageMime {
  if (bytes.byteLength < 12) {
    throw new Error('Image file is too small or corrupted.');
  }
  if (bytes.byteLength > MAX_IMAGE_RAW_BYTES) {
    throw new Error('Image exceeds the 5 MB security size limit.');
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  if (isPng) return 'image/png';

  // JPEG: FF D8 FF
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (isJpeg) return 'image/jpeg';

  // WebP: "RIFF" .... "WEBP"
  const isWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  if (isWebp) return 'image/webp';

  throw new Error('Unsupported or unsafe image format. Only PNG, JPEG, and WebP are permitted.');
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function parseTimeToMinutes(hhmm: string): number {
  if (hhmm === '24:00') return 1440;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Invalid time format: ${hhmm}`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutesToTime(minutes: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(minutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function generateId(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}
