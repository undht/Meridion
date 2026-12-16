import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_SCHEMA_VERSION,
  MAX_IMAGE_RAW_BYTES,
  computeBackupChecksum,
  countWords,
  parseAndValidateAiCommands,
  parseAndVerifyBackupBundle,
  safeJsonParse,
  validateImageMagicBytes,
} from './security';
import { createSeedWorkspaceState } from './seedData';
import {
  applyAiCommandDiff,
  buildAiCommandDiff,
  commitStateChange,
  createInitialHistory,
  redoState,
  undoState,
} from './store';
import { computeAllProgressRollups, flattenGoalTree } from './treeUtils';

test('safeJsonParse recursively strips __proto__, constructor, and prototype keys', () => {
  const malicious =
    '{"title":"Safe","__proto__":{"polluted":true},"nested":{"constructor":{"prototype":{"evil":1}},"ok":42}}';
  const cleaned = safeJsonParse(malicious) as Record<string, unknown>;
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
  const nested = cleaned.nested as Record<string, unknown>;
  assert.equal(Object.prototype.hasOwnProperty.call(nested, 'constructor'), false);
  assert.equal(nested.ok, 42);
});

test('AI command schema rejects unknown keys, oversized strings, and malformed JSON', () => {
  assert.throws(() => parseAndValidateAiCommands('{broken json'));

  // Unknown key rejected by .strict()
  assert.throws(() =>
    parseAndValidateAiCommands(
      JSON.stringify({
        summary: 'Injected',
        evilExtraField: 'drop table',
      })
    )
  );

  // Oversized title rejected
  assert.throws(() =>
    parseAndValidateAiCommands(
      JSON.stringify({
        holidays: [{ label: 'X'.repeat(500), startDate: '2026-12-20' }],
      })
    )
  );

  // Valid nested payload succeeds and preserves XSS strings safely as inert plain data
  const xssString = '<img src=x onerror=alert(1)>';
  const parsed = parseAndValidateAiCommands(
    JSON.stringify({
      summary: 'Add test goal',
      goals: [
        {
          title: xssString,
          targetDate: '2026-12-30',
          color: 'emerald',
          tasks: [
            {
              title: 'Parent',
              estimatedMinutes: 60,
              subtasks: [{ title: 'Child', estimatedMinutes: 30 }],
            },
          ],
        },
      ],
    })
  );
  assert.equal(parsed.goals?.[0].title, xssString);
});

test('Backup SHA-256 verification succeeds on valid bundle and rejects tampered payload', async () => {
  const state = createSeedWorkspaceState(new Date('2026-12-15T09:00:00Z'));
  const checksum = await computeBackupChecksum(state, []);
  const bundle = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: '2026-12-15T09:00:00.000Z',
    sha256Checksum: checksum,
    data: state,
    images: [],
  };

  const verified = await parseAndVerifyBackupBundle(JSON.stringify(bundle));
  assert.equal(verified.data.goals.length, state.goals.length);

  // Tamper with a single character in motto without updating checksum
  const tampered = structuredClone(bundle);
  tampered.data.personalization.motto = 'Tampered motto!';
  await assert.rejects(
    () => parseAndVerifyBackupBundle(JSON.stringify(tampered)),
    /SHA-256 checksum mismatch/
  );
});

test('validateImageMagicBytes permits only PNG, JPEG, and WebP and rejects SVG/HTML/oversized', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  assert.equal(validateImageMagicBytes(png), 'image/png');

  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  assert.equal(validateImageMagicBytes(jpeg), 'image/jpeg');

  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  assert.equal(validateImageMagicBytes(webp), 'image/webp');

  // SVG / HTML script payload must be rejected
  const svgBytes = new TextEncoder().encode('<svg onload=alert(1)></svg>');
  assert.throws(() => validateImageMagicBytes(svgBytes), /Unsupported or unsafe/);

  // Oversized buffer rejected
  const huge = new Uint8Array(MAX_IMAGE_RAW_BYTES + 1);
  huge.set(png);
  assert.throws(() => validateImageMagicBytes(huge), /5 MB security size limit/);
});

test('Atomic Undo/Redo store reverts and reapplies AI command diffs cleanly', () => {
  const initial = createSeedWorkspaceState(new Date('2026-12-15T09:00:00Z'));
  let history = createInitialHistory(initial);
  const startGoals = initial.goals.length;

  const payload = parseAndValidateAiCommands(
    JSON.stringify({
      summary: 'Add sprint goal',
      goals: [
        {
          title: 'Q1 Launch Readiness',
          targetDate: '2027-01-15',
          tasks: [{ title: 'Audit performance', estimatedMinutes: 45 }],
        },
      ],
    })
  );

  const diff = buildAiCommandDiff(history.present, payload);
  assert.equal(diff.goalsToAdd.length, 1);
  assert.equal(diff.tasksToAdd.length, 1);

  history = commitStateChange(history, diff.summary, (prev) =>
    applyAiCommandDiff(prev, diff)
  );
  assert.equal(history.present.goals.length, startGoals + 1);

  history = undoState(history);
  assert.equal(history.present.goals.length, startGoals);

  history = redoState(history);
  assert.equal(history.present.goals.length, startGoals + 1);
});

test('Tree virtualization and rollups scale smoothly to 1,200 deeply nested tasks', () => {
  const state = createSeedWorkspaceState(new Date('2026-12-15T09:00:00Z'));
  const bigTasks = [...state.tasks];
  let parentId: string | null = null;
  for (let i = 0; i < 1200; i++) {
    const id = `stress_${i}`;
    bigTasks.push({
      id,
      goalId: state.goals[0].id,
      parentId: i % 10 === 0 ? null : parentId,
      title: `Nested task ${i}`,
      estimatedMinutes: 15,
      completed: i % 2 === 0,
      order: i,
      createdAt: '2026-12-15T00:00:00Z',
    });
    parentId = id;
  }

  const start = performance.now();
  const rows = flattenGoalTree(state.goals, bigTasks, new Set());
  const rollups = computeAllProgressRollups(state.goals, bigTasks);
  const elapsedMs = performance.now() - start;

  assert.ok(rows.length > 1200);
  // 120 chains of 10 nodes yield 120 leaf tasks plus seed leaves
  assert.ok(rollups.goalRollups.get(state.goals[0].id)!.totalCount >= 120);
  assert.ok(elapsedMs < 150, `Expected <150ms flatten+rollup, got ${elapsedMs.toFixed(1)}ms`);
});

test('countWords enforces Quit-Tax minimum 10-word threshold accurately', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('too short'), 2);
  assert.equal(
    countWords('I stopped early because an urgent client outage required immediate debugging'),
    11
  );
});

test('Goals and sub-tasks allow opt-in estimatedMinutes and roll up untimed/mixed trees cleanly', () => {
  const payload = parseAndValidateAiCommands(
    JSON.stringify({
      summary: 'Untimed and opt-in goal breakdown',
      goals: [
        {
          title: 'Untimed Goal',
          targetDate: '2026-12-30',
          tasks: [
            { title: 'Untimed Leaf A' },
            { title: 'Timed Leaf B', estimatedMinutes: 60 },
          ],
        },
        {
          title: 'Goal With Direct Time Budget',
          targetDate: '2026-12-31',
          estimatedMinutes: 300,
          tasks: [{ title: 'Untimed Step 1' }, { title: 'Untimed Step 2', completed: true }],
        },
      ],
    })
  );

  const base = createSeedWorkspaceState(new Date('2026-12-15T09:00:00Z'));
  const diff = buildAiCommandDiff(base, payload);
  assert.equal(diff.goalsToAdd.length, 2);
  assert.equal(diff.tasksToAdd.length, 4);
  assert.equal(diff.tasksToAdd[0].estimatedMinutes, null);
  assert.equal(diff.tasksToAdd[1].estimatedMinutes, 60);
  assert.equal(diff.goalsToAdd[1].estimatedMinutes, 300);

  // Mark Untimed Leaf A completed and check mixed sibling progress isn't dropped to 0%
  const tasksWithCompletion = diff.tasksToAdd.map((t, i) =>
    i === 0 ? { ...t, completed: true } : t
  );
  const { goalRollups } = computeAllProgressRollups(diff.goalsToAdd, tasksWithCompletion);

  const mixedGoalRollup = goalRollups.get(diff.goalsToAdd[0].id)!;
  assert.equal(mixedGoalRollup.completedCount, 1);
  assert.equal(mixedGoalRollup.totalCount, 2);
  assert.equal(mixedGoalRollup.totalMinutes, 60);
  assert.equal(mixedGoalRollup.percent, 50);

  const budgetedGoalRollup = goalRollups.get(diff.goalsToAdd[1].id)!;
  assert.equal(budgetedGoalRollup.completedCount, 1);
  assert.equal(budgetedGoalRollup.totalCount, 2);
  assert.equal(budgetedGoalRollup.totalMinutes, 300);
  assert.equal(budgetedGoalRollup.percent, 50);
});

test('Standalone and daily-varying routine tasks validate, flatten, and track per-date completion', () => {
  const payload = parseAndValidateAiCommands(
    JSON.stringify({
      summary: 'Add standalone and routine tasks',
      tasks: [
        {
          title: 'Send tax receipt',
          dueDate: '2026-12-14',
        },
        {
          title: 'Workout Routine',
          taskKind: 'routine',
          recurrenceDays: [1, 3, 5],
          estimatedMinutes: 45,
          dayVariants: {
            '1': { title: 'Upper Body Strength', estimatedMinutes: 60 },
            '3': { title: 'Zone 2 Run', estimatedMinutes: 35 },
          },
        },
      ],
    })
  );

  const base = createSeedWorkspaceState(new Date('2026-12-15T09:00:00Z'));
  const diff = buildAiCommandDiff(base, payload);
  assert.equal(diff.tasksToAdd.length, 2);
  assert.equal(diff.tasksToAdd[0].goalId, null);
  assert.equal(diff.tasksToAdd[0].taskKind, 'once');
  assert.equal(diff.tasksToAdd[1].goalId, null);
  assert.equal(diff.tasksToAdd[1].taskKind, 'routine');

  // Mark Monday (2026-12-14) done on the routine task, leaving Wednesday (2026-12-16) open
  const tasks = diff.tasksToAdd.map((t) =>
    t.taskKind === 'routine' ? { ...t, completedDates: ['2026-12-14'] } : t
  );

  const monRows = flattenGoalTree([], tasks, new Set(), 'Upper', '2026-12-14');
  assert.equal(monRows[0]?.kind, 'section');
  assert.equal(monRows[1]?.kind, 'task');
  if (monRows[1]?.kind === 'task') {
    assert.equal(monRows[1].goal, null);
    assert.equal(monRows[1].progress.completedCount, 1);
    assert.equal(monRows[1].progress.totalMinutes, 60);
  }

  const wedRows = flattenGoalTree([], tasks, new Set(), 'Zone 2', '2026-12-16');
  assert.equal(wedRows.length, 2);
  if (wedRows[1]?.kind === 'task') {
    assert.equal(wedRows[1].progress.completedCount, 0);
    assert.equal(wedRows[1].progress.totalMinutes, 35);
  }
});

test('Goals-only flatten excludes standalone tasks and keeps nested items collapsed until expanded', () => {
  const payload = parseAndValidateAiCommands(
    JSON.stringify({
      summary: 'Nested goal plus standalone task',
      goals: [
        {
          title: 'Launch Product',
          targetDate: '2026-12-30',
          tasks: [
            {
              title: 'Phase 1',
              subtasks: [{ title: 'Sub-step A' }],
            },
          ],
        },
      ],
      tasks: [{ title: 'Standalone Errand' }],
    })
  );

  const base = createSeedWorkspaceState(new Date('2026-12-15T09:00:00Z'));
  const diff = buildAiCommandDiff(base, payload);
  const allIds = new Set([
    ...diff.goalsToAdd.map((g) => g.id),
    ...diff.tasksToAdd.map((t) => t.id),
  ]);

  // All collapsed: only top-level Goal row shown; standalone task excluded
  const collapsedRows = flattenGoalTree(
    diff.goalsToAdd,
    diff.tasksToAdd,
    allIds,
    '',
    '2026-12-15',
    { includeStandalone: false }
  );
  assert.equal(collapsedRows.length, 1);
  assert.equal(collapsedRows[0].kind, 'goal');

  // Expand only the Goal: Phase 1 appears, while Sub-step A remains collapsed
  const goalOnlyExpanded = new Set(allIds);
  goalOnlyExpanded.delete(diff.goalsToAdd[0].id);
  const goalExpandedRows = flattenGoalTree(
    diff.goalsToAdd,
    diff.tasksToAdd,
    goalOnlyExpanded,
    '',
    '2026-12-15',
    { includeStandalone: false }
  );
  assert.equal(goalExpandedRows.length, 2);
  assert.equal(goalExpandedRows[1].kind, 'task');
  if (goalExpandedRows[1].kind === 'task') {
    assert.equal(goalExpandedRows[1].task.title, 'Phase 1');
    assert.equal(goalExpandedRows[1].isCollapsed, true);
  }
});


