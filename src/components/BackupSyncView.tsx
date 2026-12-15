import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileUp,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  downloadLocalBackupFile,
  persistSanitizedBackupImages,
  verifyAndSanitizeBackupText,
  type VerifiedBackupPreview,
} from '../core/backup';
import {
  loadRollbackSnapshot,
  saveRollbackSnapshot,
} from '../core/indexedDb';
import { computeBackupDiff, type BackupDiffSummary } from '../core/store';
import { createEmptyWorkspaceState } from '../core/seedData';
import type { RollbackSnapshot, WorkspaceState } from '../core/types';

interface BackupSyncViewProps {
  state: WorkspaceState;
  onRestoreState: (
    nextState: WorkspaceState,
    label: string
  ) => Promise<void> | void;
}

export const BackupSyncView: React.FC<BackupSyncViewProps> = ({
  state,
  onRestoreState,
}) => {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [pendingRestore, setPendingRestore] = useState<{
    verified: VerifiedBackupPreview;
    diff: BackupDiffSummary;
  } | null>(null);

  const [rollback, setRollback] = useState<RollbackSnapshot | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    void loadRollbackSnapshot().then((snap) => setRollback(snap));
  }, []);

  const handleLocalDownload = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const filename = await downloadLocalBackupFile(state);
      setStatusMessage(
        `Downloaded verified local backup "${filename}" (temporary Blob URL revoked).`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to generate local backup.'
      );
    }
  };

  const inspectBackupText = async (rawText: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const verified = await verifyAndSanitizeBackupText(rawText);
      const diff = computeBackupDiff(
        state,
        verified.bundle.data,
        verified.bundle.exportedAt,
        verified.sanitizedBlobs.length
      );
      setPendingRestore({ verified, diff });
    } catch (err) {
      setPendingRestore(null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Backup verification failed.'
      );
    }
  };

  const handleLocalFileSelected = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    await inspectBackupText(text);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setErrorMessage(null);
    try {
      const snapshot: RollbackSnapshot = {
        savedAt: new Date().toISOString(),
        reason: 'Pre-import rollback snapshot',
        state,
      };
      await saveRollbackSnapshot(snapshot);
      setRollback(snapshot);

      await persistSanitizedBackupImages(pendingRestore.verified.sanitizedBlobs);
      await onRestoreState(
        pendingRestore.verified.bundle.data,
        'Restore local backup'
      );

      setStatusMessage(
        `Restored backup from ${pendingRestore.diff.exportedAt}. Automatic pre-import rollback saved locally.`
      );
      setPendingRestore(null);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to apply restore.'
      );
    }
  };

  const handleRestoreRollback = async () => {
    if (!rollback) return;
    await onRestoreState(rollback.state, 'Restore pre-import rollback snapshot');
    setStatusMessage(
      `Restored workspace to rollback snapshot saved at ${new Date(
        rollback.savedAt
      ).toLocaleString()}.`
    );
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50 dark:bg-[#121214]">
      <div className="max-w-4xl mx-auto px-6 py-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Local Backup & Portability
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
            100% offline, local-only workspace stored in IndexedDB with zero external
            network access. Export or restore self-contained cryptographically verified{' '}
            <code className="font-mono">.json</code> bundles directly on your device.
          </p>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-900 dark:text-emerald-200"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-900 dark:text-rose-200 font-mono whitespace-pre-wrap"
          >
            {errorMessage}
          </div>
        )}

        {/* Restore Summary / Diff Preview Card */}
        {pendingRestore && (
          <section
            data-testid="backup-restore-diff"
            className="bg-white dark:bg-zinc-900 border-2 border-slate-900 dark:border-zinc-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Verified Restore Preview
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-zinc-400">
                SHA-256 valid · Exported{' '}
                {pendingRestore.diff.exportedAt.slice(0, 19).replace('T', ' ')}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {(
                [
                  ['Goals', pendingRestore.diff.goals],
                  ['Tasks', pendingRestore.diff.tasks],
                  ['Blocks', pendingRestore.diff.blocks],
                  ['Routines', pendingRestore.diff.routines],
                  ['Holidays', pendingRestore.diff.holidays],
                  ['Notes', pendingRestore.diff.notes],
                  ['Logs', pendingRestore.diff.sessionLogs],
                ] as const
              ).map(([label, counts]) => (
                <div
                  key={label}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800"
                >
                  <div className="text-slate-500 dark:text-zinc-400">{label}</div>
                  <div className="font-mono tabular-nums text-slate-900 dark:text-zinc-100 font-semibold mt-0.5">
                    {counts.current} → {counts.incoming}
                  </div>
                </div>
              ))}
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                <div className="text-slate-500 dark:text-zinc-400">Sanitized Images</div>
                <div className="font-mono tabular-nums text-slate-900 dark:text-zinc-100 font-semibold mt-0.5">
                  {pendingRestore.diff.imagesIncoming} WebP
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-zinc-800">
              <span className="text-xs text-slate-600 dark:text-zinc-400">
                An automatic pre-import rollback snapshot will be saved to IndexedDB
                before replacing current state.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingRestore(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRestore}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
                >
                  Restore Atomically
                </button>
              </div>
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Export Card */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col justify-between gap-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Export Portable Bundle (.json)
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                Generates <code className="font-mono">execution-os-backup-YYYY-MM-DD.json</code>{' '}
                directly in memory with <code className="font-mono">schemaVersion</code>,{' '}
                <code className="font-mono">sha256Checksum</code>, all goals, nested
                sub-tasks, routines, holidays, calendar blocks, session logs, notes, and
                compressed WebP personalization images.
              </p>

              <dl className="mt-4 grid grid-cols-2 gap-2 text-xs pt-3 border-t border-slate-100 dark:border-zinc-800">
                <div className="flex justify-between pr-2">
                  <dt className="text-slate-500 dark:text-zinc-400">Goals</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100">
                    {state.goals.length}
                  </dd>
                </div>
                <div className="flex justify-between pr-2">
                  <dt className="text-slate-500 dark:text-zinc-400">Tasks</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100">
                    {state.tasks.length}
                  </dd>
                </div>
                <div className="flex justify-between pr-2">
                  <dt className="text-slate-500 dark:text-zinc-400">Blocks</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100">
                    {state.blocks.length}
                  </dd>
                </div>
                <div className="flex justify-between pr-2">
                  <dt className="text-slate-500 dark:text-zinc-400">Notes</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100">
                    {state.notes.length}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={handleLocalDownload}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download Backup (.json)
              </button>

              {rollback && (
                <button
                  type="button"
                  onClick={handleRestoreRollback}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore Pre-Import Rollback
                </button>
              )}

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-900/60 rounded-lg"
                >
                  Reset Workspace
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onRestoreState(
                        createEmptyWorkspaceState(),
                        'Reset workspace to blank'
                      );
                      setConfirmReset(false);
                      setStatusMessage('Workspace cleared to a blank slate.');
                    }}
                    className="px-3 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
                  >
                    Confirm Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Import Card */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Import &amp; Verify Local Backup
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                Every imported file passes strict Zod schema checks, recursive
                anti-prototype-pollution stripping, SHA-256 verification, and offscreen
                canvas image re-sanitization before touching your workspace.
              </p>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                void handleLocalFileSelected(e.dataTransfer.files?.[0]);
              }}
              className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
                isDraggingFile
                  ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                  : 'border-slate-300 dark:border-zinc-700 bg-slate-50/60 dark:bg-zinc-950/60'
              }`}
            >
              <FileUp className="w-5 h-5 text-slate-400 dark:text-zinc-500 mx-auto mb-2" />
              <p className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                Drag &amp; drop a backup <code className="font-mono">.json</code> file here
              </p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Saves an automatic rollback snapshot in IndexedDB before restoring
              </p>
              <label className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Choose Local Backup File
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => {
                    void handleLocalFileSelected(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
