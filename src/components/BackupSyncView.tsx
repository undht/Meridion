import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  FileUp,
  Loader2,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  createPortableBackupBundle,
  downloadLocalBackupFile,
  persistSanitizedBackupImages,
  verifyAndSanitizeBackupText,
  type VerifiedBackupPreview,
} from '../core/backup';
import {
  DEFAULT_DRIVE_BACKUP_FILENAME,
  clearGoogleDriveMemorySession,
  downloadDriveBackupText,
  hasActiveDriveMemoryToken,
  listAppDriveBackups,
  uploadBackupToGoogleDrive,
  type DriveBackupFileEntry,
} from '../core/googleDrive';
import {
  loadDriveSyncMeta,
  loadGoogleClientId,
  loadRollbackSnapshot,
  saveDriveSyncMeta,
  saveGoogleClientId,
  saveRollbackSnapshot,
} from '../core/indexedDb';
import { computeBackupDiff, type BackupDiffSummary } from '../core/store';
import type { DriveSyncMeta, RollbackSnapshot, WorkspaceState } from '../core/types';

interface BackupSyncViewProps {
  state: WorkspaceState;
  onRestoreState: (
    nextState: WorkspaceState,
    label: string
  ) => Promise<void> | void;
}

function formatFileSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupSyncView: React.FC<BackupSyncViewProps> = ({
  state,
  onRestoreState,
}) => {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [pendingRestore, setPendingRestore] = useState<{
    sourceLabel: string;
    verified: VerifiedBackupPreview;
    diff: BackupDiffSummary;
  } | null>(null);

  const [rollback, setRollback] = useState<RollbackSnapshot | null>(null);

  // Zero-Firebase Google Drive direct client-side state
  const [googleClientId, setGoogleClientId] = useState('');
  const [driveMeta, setDriveMeta] = useState<DriveSyncMeta>({
    lastSyncedAt: null,
    fileId: null,
    fileName: null,
  });
  const [driveBusy, setDriveBusy] = useState<'export' | 'list' | 'download' | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFileEntry[] | null>(null);
  const [confirmDriveOverwrite, setConfirmDriveOverwrite] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [hasMemorySession, setHasMemorySession] = useState(false);

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  useEffect(() => {
    void loadRollbackSnapshot().then((snap) => setRollback(snap));
    void loadGoogleClientId().then((id) => {
      setGoogleClientId(id);
      setHasMemorySession(hasActiveDriveMemoryToken(id));
    });
    void loadDriveSyncMeta().then((meta) => setDriveMeta(meta));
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

  const inspectBackupText = async (rawText: string, sourceLabel: string) => {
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
      setPendingRestore({ sourceLabel, verified, diff });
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
    await inspectBackupText(text, `Local file (${file.name})`);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setErrorMessage(null);
    try {
      const snapshot: RollbackSnapshot = {
        savedAt: new Date().toISOString(),
        reason: `Pre-import rollback (${pendingRestore.sourceLabel})`,
        state,
      };
      await saveRollbackSnapshot(snapshot);
      setRollback(snapshot);

      await persistSanitizedBackupImages(pendingRestore.verified.sanitizedBlobs);
      await onRestoreState(
        pendingRestore.verified.bundle.data,
        `Restore from ${pendingRestore.sourceLabel}`
      );

      setStatusMessage(
        `Restored backup from ${pendingRestore.sourceLabel} (exported ${pendingRestore.diff.exportedAt
          .slice(0, 19)
          .replace('T', ' ')}). Automatic pre-import rollback saved locally.`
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

  const handleClientIdChange = (nextValue: string) => {
    setGoogleClientId(nextValue);
    setHasMemorySession(hasActiveDriveMemoryToken(nextValue));
  };

  const handleClientIdBlur = async () => {
    await saveGoogleClientId(googleClientId);
  };

  const handleCopyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(currentOrigin);
      setCopiedOrigin(true);
      setTimeout(() => setCopiedOrigin(false), 1800);
    } catch {
      // Clipboard blocked in restricted frame
    }
  };

  const handleRequestDriveExport = () => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (driveMeta.fileId) {
      setConfirmDriveOverwrite(true);
      return;
    }
    void executeDriveExport('new');
  };

  const executeDriveExport = async (mode: 'overwrite' | 'new') => {
    setConfirmDriveOverwrite(false);
    setErrorMessage(null);
    setStatusMessage(null);
    setDriveBusy('export');
    try {
      await saveGoogleClientId(googleClientId);
      const bundle = await createPortableBackupBundle(state);
      const fileName =
        mode === 'overwrite'
          ? driveMeta.fileName || DEFAULT_DRIVE_BACKUP_FILENAME
          : mode === 'new' && driveMeta.fileId
          ? `ExecutionOS-Backup-${new Date().toISOString().slice(0, 10)}.json`
          : DEFAULT_DRIVE_BACKUP_FILENAME;

      const result = await uploadBackupToGoogleDrive(googleClientId, bundle, {
        existingFileId: mode === 'overwrite' ? driveMeta.fileId : null,
        fileName,
      });

      const nextMeta: DriveSyncMeta = {
        lastSyncedAt: result.syncedAt,
        fileId: result.fileId,
        fileName: result.fileName,
      };
      await saveDriveSyncMeta(nextMeta);
      setDriveMeta(nextMeta);
      setHasMemorySession(hasActiveDriveMemoryToken(googleClientId));
      setStatusMessage(
        `Exported verified backup "${result.fileName}" directly to your Google Drive.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Google Drive export failed.'
      );
    } finally {
      setDriveBusy(null);
    }
  };

  const handleListDriveBackups = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setConfirmDriveOverwrite(false);
    setDriveBusy('list');
    try {
      await saveGoogleClientId(googleClientId);
      const files = await listAppDriveBackups(googleClientId);
      setDriveFiles(files);
      setHasMemorySession(hasActiveDriveMemoryToken(googleClientId));
      if (files.length === 0) {
        setStatusMessage(
          'No Meridian backup files found in your Google Drive yet. Export a backup first.'
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not list Google Drive backups.'
      );
    } finally {
      setDriveBusy(null);
    }
  };

  const handleSelectDriveFile = async (entry: DriveBackupFileEntry) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setDriveBusy('download');
    try {
      const rawText = await downloadDriveBackupText(googleClientId, entry.id);
      await inspectBackupText(rawText, `Google Drive (${entry.name})`);
      const nextMeta: DriveSyncMeta = {
        lastSyncedAt: entry.modifiedTime,
        fileId: entry.id,
        fileName: entry.name,
      };
      await saveDriveSyncMeta(nextMeta);
      setDriveMeta(nextMeta);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to download Google Drive backup.'
      );
    } finally {
      setDriveBusy(null);
    }
  };

  const handleDisconnectDrive = () => {
    clearGoogleDriveMemorySession();
    setHasMemorySession(false);
    setDriveFiles(null);
    setConfirmDriveOverwrite(false);
    setStatusMessage('Cleared in-memory Google Drive access token.');
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50 dark:bg-[#141416]">
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Backup &amp; Google Drive Sync
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
            100% local-first workspace stored in IndexedDB. Network traffic stays dormant
            until you click a Google Drive action — zero Firebase, zero backend server,
            and identical SHA-256 + Zod verification on every restore.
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

        {/* Restore Summary / Diff Preview Card (Shared by Local & Google Drive Imports) */}
        {pendingRestore && (
          <section
            data-testid="backup-restore-diff"
            className="bg-white dark:bg-zinc-900 border-2 border-slate-900 dark:border-zinc-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Verified Restore Preview · {pendingRestore.sourceLabel}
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

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Column 1: Local File Backup (100% Offline) */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Local File Backup (100% Offline)
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                Download or restore self-contained{' '}
                <code className="font-mono">execution-os-backup-YYYY-MM-DD.json</code>{' '}
                bundles with <code className="font-mono">sha256Checksum</code>, strict
                Zod validation, and WebP-sanitized cover media.
              </p>
            </div>

            <dl className="grid grid-cols-4 gap-2 text-xs py-3 border-y border-slate-100 dark:border-zinc-800">
              <div>
                <dt className="text-slate-500 dark:text-zinc-400">Goals</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-100 mt-0.5">
                  {state.goals.length}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-zinc-400">Tasks</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-100 mt-0.5">
                  {state.tasks.length}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-zinc-400">Blocks</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-100 mt-0.5">
                  {state.blocks.length}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-zinc-400">Notes</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-100 mt-0.5">
                  {state.notes.length}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleLocalDownload}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download Backup (.json)
              </button>

              {rollback && (
                <button
                  type="button"
                  onClick={handleRestoreRollback}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore Pre-Import Rollback
                </button>
              )}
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
              className={`border-2 border-dashed rounded-xl p-5 text-center transition-colors ${
                isDraggingFile
                  ? 'border-blue-600 dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                  : 'border-slate-300 dark:border-zinc-700 bg-slate-50/60 dark:bg-zinc-950/50'
              }`}
            >
              <FileUp className="w-5 h-5 text-slate-400 dark:text-zinc-500 mx-auto mb-1.5" />
              <p className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                Drag &amp; drop a local backup <code className="font-mono">.json</code> file
              </p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Verified before touching your workspace · auto-saves rollback snapshot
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

          {/* Column 2: Direct Google Drive Export & Import (Zero Firebase, Zero Backend) */}
          <section
            data-testid="google-drive-sync-card"
            className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Google Drive Sync (Direct · No Firebase)
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  Pure client-side OAuth via Google Identity Services using only the
                  least-privilege <code className="font-mono">drive.file</code> scope.
                  Cannot see other Drive files; access tokens stay in RAM only.
                </p>
              </div>
              {hasMemorySession && (
                <button
                  type="button"
                  onClick={handleDisconnectDrive}
                  title="Revoke and clear in-memory access token"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-md whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3 h-3" />
                  Disconnect
                </button>
              )}
            </div>

            {/* Client ID Input (stored locally in IndexedDB, never a secret) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="google-oauth-client-id"
                  className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                >
                  Google OAuth Web Client ID
                </label>
                <button
                  type="button"
                  onClick={() => setShowSetupGuide((v) => !v)}
                  aria-expanded={showSetupGuide}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 whitespace-nowrap"
                >
                  <span>Setup guide</span>
                  {showSetupGuide ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <input
                id="google-oauth-client-id"
                type="text"
                value={googleClientId}
                onChange={(e) => handleClientIdChange(e.target.value)}
                onBlur={() => void handleClientIdBlur()}
                placeholder="1234567890-xxxx.apps.googleusercontent.com"
                spellCheck={false}
                autoComplete="off"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 rounded-lg focus:outline-none focus:bg-white dark:focus:bg-zinc-950 focus:border-blue-600 dark:focus:border-blue-500"
              />
            </div>

            {showSetupGuide && (
              <div
                data-testid="drive-setup-guide"
                className="p-3.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs text-slate-600 dark:text-zinc-400 space-y-2 leading-relaxed"
              >
                <p className="font-semibold text-slate-900 dark:text-zinc-100">
                  One-time setup (free, no Firebase or server required):
                </p>
                <ol className="list-decimal list-inside space-y-1">
                  <li>
                    In Google Cloud Console, enable the{' '}
                    <strong className="text-slate-800 dark:text-zinc-200">
                      Google Drive API
                    </strong>
                    .
                  </li>
                  <li>
                    Under{' '}
                    <strong className="text-slate-800 dark:text-zinc-200">
                      APIs &amp; Services → Credentials
                    </strong>
                    , create an{' '}
                    <strong className="text-slate-800 dark:text-zinc-200">
                      OAuth 2.0 Client ID
                    </strong>{' '}
                    of type{' '}
                    <strong className="text-slate-800 dark:text-zinc-200">
                      Web application
                    </strong>
                    .
                  </li>
                  <li>
                    Add this exact origin under{' '}
                    <strong className="text-slate-800 dark:text-zinc-200">
                      Authorized JavaScript origins
                    </strong>
                    , then paste your Client ID above:
                  </li>
                </ol>
                <div className="flex items-center justify-between gap-2 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-md px-2.5 py-1.5">
                  <code className="font-mono text-[11px] text-slate-900 dark:text-zinc-100 truncate">
                    {currentOrigin}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyOrigin()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded whitespace-nowrap shrink-0"
                  >
                    {copiedOrigin ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy origin
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Export / Import Actions */}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={driveBusy !== null}
                onClick={handleRequestDriveExport}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {driveBusy === 'export' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                Export to Google Drive
              </button>

              <button
                type="button"
                disabled={driveBusy !== null}
                onClick={() => void handleListDriveBackups()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {driveBusy === 'list' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudDownload className="w-3.5 h-3.5" />
                )}
                Import from Google Drive
              </button>
            </div>

            {/* Explicit Overwrite Confirmation when a previous Drive backup is tracked */}
            {confirmDriveOverwrite && driveMeta.fileId && (
              <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs space-y-2.5">
                <p className="text-amber-950 dark:text-amber-200 font-medium">
                  Overwrite existing{' '}
                  <code className="font-mono">
                    {driveMeta.fileName || DEFAULT_DRIVE_BACKUP_FILENAME}
                  </code>{' '}
                  on Google Drive?
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void executeDriveExport('overwrite')}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-md whitespace-nowrap"
                  >
                    Update Existing File
                  </button>
                  <button
                    type="button"
                    onClick={() => void executeDriveExport('new')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 rounded-md whitespace-nowrap"
                  >
                    Save as New File
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDriveOverwrite(false)}
                    className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Drive File Picker List (after clicking Import from Google Drive) */}
            {driveFiles && driveFiles.length > 0 && (
              <div className="border border-slate-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-[11px] font-medium text-slate-600 dark:text-zinc-400 flex items-center justify-between">
                  <span>Select a Google Drive backup to inspect &amp; verify</span>
                  <span className="font-mono tabular-nums">{driveFiles.length} found</span>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-52 overflow-y-auto">
                  {driveFiles.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate font-mono">
                          {entry.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                          {new Date(entry.modifiedTime).toLocaleString()}
                          {entry.sizeBytes ? ` · ${formatFileSize(entry.sizeBytes)}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={driveBusy !== null}
                        onClick={() => void handleSelectDriveFile(entry)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                      >
                        {driveBusy === 'download' ? 'Loading...' : 'Inspect & Restore'}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Last Synced Metadata */}
            <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
              <span>
                Target file:{' '}
                <code className="font-mono text-slate-700 dark:text-zinc-300">
                  {driveMeta.fileName || DEFAULT_DRIVE_BACKUP_FILENAME}
                </code>
              </span>
              <span className="font-mono tabular-nums">
                {driveMeta.lastSyncedAt
                  ? `Last synced ${new Date(driveMeta.lastSyncedAt).toLocaleString()}`
                  : 'Not synced yet'}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
