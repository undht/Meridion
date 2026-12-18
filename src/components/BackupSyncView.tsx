import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  downloadLocalBackupFile,
  persistSanitizedBackupImages,
  verifyAndSanitizeBackupText,
  type VerifiedBackupPreview,
} from '../core/backup';
import {
  DEFAULT_CLOUD_BACKUP_ID,
  DEFAULT_CLOUD_BACKUP_NAME,
  type CloudBackupEntry,
  type CloudUser,
  UnauthorizedDomainError,
  deleteCloudBackup,
  downloadBackupBundleJsonFromCloud,
  exportBackupToGoogleAccount,
  listGoogleAccountBackups,
  signInWithGoogleAccount,
  signOutGoogleAccount,
  subscribeCloudAuth,
} from '../core/cloudBackup';
import {
  loadRollbackSnapshot,
  saveRollbackSnapshot,
} from '../core/indexedDb';
import { computeBackupDiff, type BackupDiffSummary } from '../core/store';
import type { RollbackSnapshot, WorkspaceState } from '../core/types';

interface BackupSyncViewProps {
  state: WorkspaceState;
  onRestoreState: (
    nextState: WorkspaceState,
    label: string
  ) => Promise<void> | void;
}

type CloudConfirmAction =
  | { kind: 'overwrite'; entry: CloudBackupEntry }
  | { kind: 'delete'; entry: CloudBackupEntry };

function triggerJsonDownload(rawJson: string, filename: string): void {
  const blob = new Blob([rawJson], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 100);
  }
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

  // Google Account Cloud Backup State (Firebase Auth + Firestore)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<{
    domain: string;
    projectId: string;
    firebaseSettingsUrl: string;
  } | null>(null);
  const [domainCopied, setDomainCopied] = useState<string | null>(null);

  const [cloudBackups, setCloudBackups] = useState<CloudBackupEntry[]>([]);
  const [isLoadingBackups, setIsLoadingBackups] = useState(false);
  const [cloudBusyAction, setCloudBusyAction] = useState<string | null>(null);
  const [confirmCloudAction, setConfirmCloudAction] =
    useState<CloudConfirmAction | null>(null);

  useEffect(() => {
    void loadRollbackSnapshot().then((snap) => setRollback(snap));
  }, []);

  const refreshCloudBackups = useCallback(async () => {
    setIsLoadingBackups(true);
    setErrorMessage(null);
    try {
      const entries = await listGoogleAccountBackups();
      setCloudBackups(entries);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to load backups from your Google account.'
      );
    } finally {
      setIsLoadingBackups(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeCloudAuth((user) => {
      setCloudUser(user);
      setIsCheckingAuth(false);
      if (user) {
        setAuthNotice(null);
        setUnauthorizedDomain(null);
        void refreshCloudBackups();
      } else {
        setCloudBackups([]);
      }
    });
    return unsubscribe;
  }, [refreshCloudBackups]);

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setDomainCopied(text);
      setTimeout(() => setDomainCopied(null), 2200);
    } catch {
      setDomainCopied(text);
      setTimeout(() => setDomainCopied(null), 2200);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setErrorMessage(null);
    setUnauthorizedDomain(null);
    try {
      const user = await signInWithGoogleAccount();
      setCloudUser(user);
      await refreshCloudBackups();
    } catch (err) {
      if (err instanceof UnauthorizedDomainError) {
        setUnauthorizedDomain({
          domain: err.domain,
          projectId: err.projectId,
          firebaseSettingsUrl: err.firebaseSettingsUrl,
        });
        setAuthNotice(
          `Domain "${err.domain}" must be authorized once in Firebase Authentication settings.`
        );
      } else {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('unauthorized-domain')) {
          const currentDomain =
            typeof window !== 'undefined'
              ? window.location.hostname
              : 'current domain';
          setUnauthorizedDomain({
            domain: currentDomain,
            projectId: 'gen-lang-client-0634932642',
            firebaseSettingsUrl:
              'https://console.firebase.google.com/project/gen-lang-client-0634932642/authentication/settings',
          });
        } else {
          setAuthNotice(
            msg || 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
          );
        }
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    await signOutGoogleAccount();
    setCloudUser(null);
    setCloudBackups([]);
    setStatusMessage('Signed out of your Google account.');
  };

  const handleLocalDownload = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const filename = await downloadLocalBackupFile(state);
      setStatusMessage(
        `Downloaded verified backup "${filename}" (you can also save this directly to Google Drive on your device).`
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
    await inspectBackupText(text, `File (${file.name})`);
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
        `Restored workspace from ${pendingRestore.sourceLabel} (exported ${pendingRestore.diff.exportedAt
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

  const handleRequestExportToAccount = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const existingPrimary = cloudBackups.find(
      (b) => b.id === DEFAULT_CLOUD_BACKUP_ID
    );
    if (existingPrimary) {
      setConfirmCloudAction({ kind: 'overwrite', entry: existingPrimary });
      return;
    }
    await executeCloudExport(DEFAULT_CLOUD_BACKUP_ID, DEFAULT_CLOUD_BACKUP_NAME);
  };

  const handleSaveSnapshotCopy = async () => {
    const now = new Date();
    const stamp = `${now.toISOString().slice(0, 10)}-${String(
      now.getHours()
    ).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(
      now.getSeconds()
    ).padStart(2, '0')}`;
    await executeCloudExport(
      `snap_${stamp}`,
      `ExecutionOS-Backup-${stamp}.json`
    );
  };

  const executeCloudExport = async (backupId: string, name: string) => {
    setConfirmCloudAction(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setCloudBusyAction('export');
    try {
      const saved = await exportBackupToGoogleAccount(state, {
        backupId,
        name,
      });
      setStatusMessage(
        `Saved verified backup "${saved.name}" to your Google account. You can now sign in on another device to import it.`
      );
      await refreshCloudBackups();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to save backup to Google account.'
      );
    } finally {
      setCloudBusyAction(null);
    }
  };

  const handleImportFromAccount = async (entry: CloudBackupEntry) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setCloudBusyAction(entry.id);
    try {
      const { rawJson, name } = await downloadBackupBundleJsonFromCloud(entry.id);
      await inspectBackupText(rawJson, `Google Account (${name})`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to import backup from Google account.'
      );
    } finally {
      setCloudBusyAction(null);
    }
  };

  const handleDownloadJsonFromAccount = async (entry: CloudBackupEntry) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setCloudBusyAction(entry.id);
    try {
      const { rawJson, name } = await downloadBackupBundleJsonFromCloud(entry.id);
      triggerJsonDownload(rawJson, name);
      setStatusMessage(`Downloaded "${name}" as a local .json file.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to download .json backup from Google account.'
      );
    } finally {
      setCloudBusyAction(null);
    }
  };

  const handleConfirmCloudModal = async () => {
    if (!confirmCloudAction) return;
    const action = confirmCloudAction;
    if (action.kind === 'overwrite') {
      await executeCloudExport(action.entry.id, action.entry.name);
    } else {
      setConfirmCloudAction(null);
      setErrorMessage(null);
      setStatusMessage(null);
      setCloudBusyAction(action.entry.id);
      try {
        await deleteCloudBackup(action.entry.id);
        setStatusMessage(
          `Deleted "${action.entry.name}" from your Google account.`
        );
        await refreshCloudBackups();
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to delete cloud backup.'
        );
      } finally {
        setCloudBusyAction(null);
      }
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50 dark:bg-[#141416]">
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Backup &amp; Cross-Device Sync
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
            Your workspace stays local-first in IndexedDB. Sign in with your Google
            account to export and import your verified JSON backup across devices — zero
            Google Drive API or Client ID setup needed — or download{' '}
            <code className="font-mono">.json</code> files directly.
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

        {/* Verified Restore Preview Diff Card */}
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
          {/* Column 1: Local / Device File Export & Import (.json) */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                File Backup (.json) — Local or Device Drive
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                Export or import a self-contained <code className="font-mono">.json</code>{' '}
                file with <code className="font-mono">sha256Checksum</code>. On any
                device with Google Drive installed, choose your Drive folder in the
                file picker to save or restore directly without any API keys.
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
                Export JSON File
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
                Drag &amp; drop a backup <code className="font-mono">.json</code> file
              </p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Pick from your device or Drive folder · auto-saves rollback snapshot
              </p>
              <label className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Import JSON File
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

          {/* Column 2: Google Account Cloud Backup (Sign in with Google -> Export / Import) */}
          <section
            data-testid="google-account-sync-card"
            className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                  <Cloud className="w-4 h-4 text-slate-700 dark:text-zinc-200" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Google Account Cloud Backup
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {cloudUser
                      ? `Signed in as ${cloudUser.email ?? cloudUser.displayName ?? 'Google User'}`
                      : 'Sign in with Google to save and import backups across devices'}
                  </p>
                </div>
              </div>

              {cloudUser && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isLoadingBackups}
                    onClick={() => void refreshCloudBackups()}
                    aria-label="Refresh cloud backups"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg transition-colors disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingBackups ? 'animate-spin' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignOut()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>

            {authNotice && !unauthorizedDomain && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
                {authNotice}
              </div>
            )}

            {unauthorizedDomain && (
              <div
                role="alert"
                className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h4 className="text-xs font-semibold text-amber-950 dark:text-amber-100">
                        One-Time Domain Approval Required
                      </h4>
                      <p className="text-xs text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                        Add this host to Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains:
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUnauthorizedDomain(null)}
                    aria-label="Dismiss guide"
                    className="p-1 text-amber-700/60 hover:text-amber-950 dark:text-amber-400/60 dark:hover:text-amber-100 rounded"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <button
                    type="button"
                    onClick={() => void handleCopyText(unauthorizedDomain.domain)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-slate-800 dark:text-zinc-200 rounded-lg"
                  >
                    {domainCopied === unauthorizedDomain.domain ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                        <span>{unauthorizedDomain.domain}</span>
                      </>
                    )}
                  </button>

                  {unauthorizedDomain.domain.includes('.run.app') && (
                    <button
                      type="button"
                      onClick={() => void handleCopyText('run.app')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-slate-700 dark:text-zinc-300 rounded-lg"
                    >
                      {domainCopied === 'run.app' ? (
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3 text-slate-400" />
                      )}
                      <span>run.app</span>
                    </button>
                  )}

                  <a
                    href={unauthorizedDomain.firebaseSettingsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-900 text-white dark:bg-amber-400 dark:text-amber-950 rounded-lg hover:opacity-90"
                  >
                    Open Authorized Domains
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}

            {isCheckingAuth ? (
              <div className="h-28 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse" />
            ) : !cloudUser ? (
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-5 space-y-4">
                <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                  No Google Drive API setup or Client ID required. Simply sign in
                  with your Google account to save your backup in one click, then
                  sign in from any other phone or computer to restore it.
                </p>

                <button
                  type="button"
                  disabled={isLoggingIn}
                  onClick={() => void handleGoogleSignIn()}
                  className="inline-flex items-center justify-center gap-3 px-4 py-2.5 bg-white dark:bg-zinc-900 text-[#1f1f1f] dark:text-zinc-100 border border-[#747775] dark:border-zinc-600 rounded-full text-sm font-medium shadow-xs hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <svg
                    className="w-[18px] h-[18px] shrink-0"
                    viewBox="0 0 48 48"
                    aria-hidden="true"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>{isLoggingIn ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Export Actions */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={cloudBusyAction !== null}
                    onClick={() => void handleRequestExportToAccount()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {cloudBusyAction === 'export' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudUpload className="w-3.5 h-3.5" />
                    )}
                    Export Backup to Google Account
                  </button>

                  <button
                    type="button"
                    disabled={cloudBusyAction !== null}
                    onClick={() => void handleSaveSnapshotCopy()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Save Snapshot Copy
                  </button>
                </div>

                {/* Saved Backups List */}
                {isLoadingBackups ? (
                  <div className="space-y-2">
                    <div className="h-12 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse" />
                    <div className="h-12 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse" />
                  </div>
                ) : cloudBackups.length === 0 ? (
                  <div className="text-center py-6 px-4 rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    No backups saved to your Google account yet. Click{' '}
                    <strong>Export Backup to Google Account</strong> above to save your
                    workspace.
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-[11px] font-medium text-slate-600 dark:text-zinc-400 flex items-center justify-between">
                      <span>Saved backups in your Google account</span>
                      <span className="font-mono tabular-nums">
                        {cloudBackups.length} saved
                      </span>
                    </div>
                    <ul className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-60 overflow-y-auto">
                      {cloudBackups.map((entry) => {
                        const busy = cloudBusyAction === entry.id;
                        return (
                          <li
                            key={entry.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate font-mono">
                                {entry.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                                {new Date(entry.exportedAt).toLocaleString()} ·{' '}
                                {entry.counts.goalsCount}G / {entry.counts.tasksCount}T /{' '}
                                {entry.counts.blocksCount}B
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={cloudBusyAction !== null}
                                onClick={() => void handleImportFromAccount(entry)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                              >
                                <CloudDownload className="w-3 h-3" />
                                {busy ? 'Loading...' : 'Import'}
                              </button>

                              <button
                                type="button"
                                disabled={cloudBusyAction !== null}
                                onClick={() =>
                                  void handleDownloadJsonFromAccount(entry)
                                }
                                title="Download this backup as a .json file"
                                aria-label={`Download ${entry.name} as JSON`}
                                className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-md disabled:opacity-50"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                disabled={cloudBusyAction !== null}
                                onClick={() =>
                                  setConfirmCloudAction({ kind: 'delete', entry })
                                }
                                aria-label={`Delete ${entry.name}`}
                                className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-md disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Confirmation Modal for Overwrite or Delete */}
      {confirmCloudAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cloud-confirm-title"
          className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800">
              <h3
                id="cloud-confirm-title"
                className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
              >
                {confirmCloudAction.kind === 'overwrite'
                  ? 'Overwrite Existing Account Backup?'
                  : 'Delete Backup from Google Account?'}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmCloudAction(null)}
                aria-label="Close dialog"
                className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
              {confirmCloudAction.kind === 'overwrite' ? (
                <>
                  <p>
                    Replace{' '}
                    <code className="font-mono text-slate-900 dark:text-zinc-100">
                      {confirmCloudAction.entry.name}
                    </code>{' '}
                    (saved{' '}
                    {new Date(
                      confirmCloudAction.entry.exportedAt
                    ).toLocaleString()}
                    ) with your current local workspace?
                  </p>
                  <ul className="grid grid-cols-2 gap-1.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-lg p-3 font-mono tabular-nums text-[11px]">
                    <li>{state.goals.length} goals</li>
                    <li>{state.tasks.length} tasks</li>
                    <li>{state.blocks.length} blocks</li>
                    <li>{state.notes.length} notes</li>
                  </ul>
                </>
              ) : (
                <p>
                  Delete{' '}
                  <code className="font-mono text-slate-900 dark:text-zinc-100">
                    {confirmCloudAction.entry.name}
                  </code>{' '}
                  from your Google account backups? This action cannot be undone.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40">
              <button
                type="button"
                onClick={() => setConfirmCloudAction(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
              >
                Cancel
              </button>
              {confirmCloudAction.kind === 'overwrite' && (
                <button
                  type="button"
                  onClick={() => void handleSaveSnapshotCopy()}
                  className="px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
                >
                  Save as New Snapshot
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleConfirmCloudModal()}
                className={`px-4 py-2 text-xs font-medium text-white rounded-lg ${
                  confirmCloudAction.kind === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200'
                }`}
              >
                {confirmCloudAction.kind === 'overwrite'
                  ? 'Overwrite Backup'
                  : 'Delete Backup'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
