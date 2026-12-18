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

test('flattenGoalTree in expanded mode starts collapsed and opens strictly one level at a time', () => {
  const state = createSeedWorkspaceState(new Date('2026-12-15T09:00:00Z'));

  // Initial state: empty expandedIds => only top-level goals are visible
  const collapsedRows = flattenGoalTree(state.goals, state.tasks, new Set(), '', 'expanded');
  assert.equal(collapsedRows.length, state.goals.length);
  assert.ok(collapsedRows.every((r) => r.kind === 'goal' && r.isCollapsed));

  // Expand only the first goal => only its direct depth-1 tasks appear (no depth 2+)
  const firstGoalId = state.goals[0].id;
  const directChildren = state.tasks.filter(
    (t) => t.goalId === firstGoalId && t.parentId === null
  );
  assert.ok(directChildren.length > 0);

  const level1Rows = flattenGoalTree(
    state.goals,
    state.tasks,
    new Set([firstGoalId]),
    '',
    'expanded'
  );
  const taskRowsLevel1 = level1Rows.filter((r) => r.kind === 'task');
  assert.equal(taskRowsLevel1.length, directChildren.length);
  assert.ok(taskRowsLevel1.every((r) => r.depth === 1));

  // Expand a direct child that itself has nested children => only its direct depth-2 tasks appear
  const parentWithChildren = directChildren.find((t) =>
    state.tasks.some((c) => c.parentId === t.id)
  );
  assert.ok(parentWithChildren, 'Seed goal should contain a nested parent task');
  const depth2Expected = state.tasks.filter((c) => c.parentId === parentWithChildren!.id);
  assert.ok(depth2Expected.length > 0);

  const level2Rows = flattenGoalTree(
    state.goals,
    state.tasks,
    new Set([firstGoalId, parentWithChildren!.id]),
    '',
    'expanded'
  );
  const taskRowsLevel2 = level2Rows.filter((r) => r.kind === 'task');
  assert.equal(taskRowsLevel2.length, directChildren.length + depth2Expected.length);
  assert.ok(taskRowsLevel2.every((r) => r.depth <= 2));

  // Search query still reveals deeply nested matches even when expandedIds is empty
  const deepestTask = state.tasks.find((t) =>
    state.tasks.some((p) => p.id === t.parentId && p.parentId !== null)
  );
  assert.ok(deepestTask, 'Seed data should have a depth 3+ task');
  const searchRows = flattenGoalTree(
    state.goals,
    state.tasks,
    new Set(),
    deepestTask!.title.slice(0, 12),
    'expanded'
  );
  assert.ok(
    searchRows.some((r) => r.kind === 'task' && r.task.id === deepestTask!.id),
    'Search should auto-reveal deeply nested matching task'
  );
});

test('Zero-knowledge E2EE derives separate auth/vault keys and protects WorkspaceState with AES-256-GCM', async () => {
  const {
    decryptEnvelopeToWorkspace,
    deriveAccountKeys,
    encryptWorkspaceToEnvelope,
    generateSaltBase64,
  } = await import('./e2eeCrypto');

  const state = createSeedWorkspaceState(new Date('2026-12-15T09:00:00Z'));
  const salt = generateSaltBase64(16);

  // Use 5,000 iterations in unit test for fast execution while exercising real PBKDF2 + HKDF + AES-GCM
  const keys = await deriveAccountKeys('Alex.Work', 'CorrectHorseBattery99!', salt, 5_000);
  assert.equal(keys.username, 'alex.work');
  assert.ok(keys.authVerifierBase64.length >= 40);

  const envelope = await encryptWorkspaceToEnvelope(
    keys.vaultKey,
    keys.username,
    state,
    'Primary Vault'
  );
  assert.equal(envelope.algorithm, 'AES-256-GCM');

  // Server database never sees plaintext seed goal titles inside ciphertext
  assert.equal(envelope.ciphertextBase64.includes(state.goals[0].title), false);

  // Decrypt succeeds with valid key & username AAD
  const decrypted = await decryptEnvelopeToWorkspace(
    keys.vaultKey,
    'alex.work',
    envelope
  );
  assert.equal(decrypted.label, 'Primary Vault');
  assert.equal(decrypted.counts.goalsCount, state.goals.length);
  assert.equal(decrypted.bundle.data.goals[0].title, state.goals[0].title);

  // Wrong password derives a different key and must fail AES-GCM authentication
  const wrongKeys = await deriveAccountKeys('alex.work', 'WrongPassword123!', salt, 5_000);
  assert.notEqual(wrongKeys.authVerifierBase64, keys.authVerifierBase64);
  await assert.rejects(
    () => decryptEnvelopeToWorkspace(wrongKeys.vaultKey, 'alex.work', envelope),
    /Unable to decrypt vault/
  );

  // Cross-account AAD mismatch must fail decryption even with the same key material
  await assert.rejects(
    () => decryptEnvelopeToWorkspace(keys.vaultKey, 'other_user', envelope),
    /Unable to decrypt vault/
  );

  // Tampered ciphertext must fail GCM authentication tag verification
  const tamperedEnvelope = {
    ...envelope,
    ciphertextBase64:
      (envelope.ciphertextBase64[0] === 'A' ? 'B' : 'A') +
      envelope.ciphertextBase64.slice(1),
  };
  await assert.rejects(
    () => decryptEnvelopeToWorkspace(keys.vaultKey, 'alex.work', tamperedEnvelope),
    /Unable to decrypt vault/
  );
});



