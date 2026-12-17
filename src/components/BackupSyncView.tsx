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
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createPortableBackupBundle,
  downloadLocalBackupFile,
  persistSanitizedBackupImages,
  verifyAndSanitizeBackupText,
  type VerifiedBackupPreview,
} from '../core/backup';
import {
  DRIVE_SYNC_FILENAME,
  DriveAuthError,
  type DriveSyncFile,
  type DriveUser,
  UnauthorizedDomainError,
  createDriveSyncFile,
  deleteDriveFile,
  downloadDriveFileText,
  googleDriveSignIn,
  googleDriveSignOut,
  initDriveAuth,
  listDriveSyncFiles,
  updateDriveSyncFile,
} from '../core/googleDrive';
import {
  loadRollbackSnapshot,
  saveRollbackSnapshot,
} from '../core/indexedDb';
import { createEmptyWorkspaceState } from '../core/seedData';
import { computeBackupDiff, type BackupDiffSummary } from '../core/store';
import type { RollbackSnapshot, WorkspaceState } from '../core/types';

interface BackupSyncViewProps {
  state: WorkspaceState;
  onRestoreState: (
    nextState: WorkspaceState,
    label: string
  ) => Promise<void> | void;
}

type DriveConfirmAction =
  | { kind: 'overwrite'; file: DriveSyncFile }
  | { kind: 'delete'; file: DriveSyncFile };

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
    sourceLabel: string;
  } | null>(null);

  const [rollback, setRollback] = useState<RollbackSnapshot | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Google Drive Auth & Live File State
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [driveUser, setDriveUser] = useState<DriveUser | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<{
    domain: string;
    projectId: string;
    firebaseSettingsUrl: string;
    gcpCredentialsUrl: string;
  } | null>(null);
  const [domainCopied, setDomainCopied] = useState<string | null>(null);

  const [driveFiles, setDriveFiles] = useState<DriveSyncFile[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [driveBusyFileId, setDriveBusyFileId] = useState<string | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [confirmDriveAction, setConfirmDriveAction] =
    useState<DriveConfirmAction | null>(null);

  useEffect(() => {
    void loadRollbackSnapshot().then((snap) => setRollback(snap));
  }, []);

  const refreshDriveFiles = useCallback(async (token: string) => {
    setIsLoadingFiles(true);
    setDriveError(null);
    try {
      const files = await listDriveSyncFiles(token);
      setDriveFiles(files);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveToken(null);
        setNeedsAuth(true);
        setAuthNotice(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Failed to load Google Drive files.'
        );
      }
    } finally {
      setIsLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initDriveAuth(
      (signedInUser, accessToken) => {
        setDriveUser(signedInUser);
        setDriveToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        setAuthNotice(null);
        setUnauthorizedDomain(null);
        void refreshDriveFiles(accessToken);
      },
      () => {
        setDriveUser(null);
        setDriveToken(null);
        setDriveFiles([]);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [refreshDriveFiles]);

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setDomainCopied(text);
      setTimeout(() => setDomainCopied(null), 2500);
    } catch {
      // Fallback if clipboard API is constrained
      setDomainCopied(text);
      setTimeout(() => setDomainCopied(null), 2500);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setDriveError(null);
    setUnauthorizedDomain(null);
    try {
      const result = await googleDriveSignIn();
      setDriveUser(result.user);
      setDriveToken(result.accessToken);
      setNeedsAuth(false);
      setUnauthorizedDomain(null);
      await refreshDriveFiles(result.accessToken);
    } catch (err) {
      if (err instanceof UnauthorizedDomainError) {
        setUnauthorizedDomain({
          domain: err.domain,
          projectId: err.projectId,
          firebaseSettingsUrl: err.firebaseSettingsUrl,
          gcpCredentialsUrl: err.gcpCredentialsUrl,
        });
        setAuthNotice(
          `Domain authorization required: "${err.domain}" is not yet registered in Firebase Authentication settings.`
        );
      } else {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('unauthorized-domain')) {
          const currentDomain =
            typeof window !== 'undefined' ? window.location.hostname : 'current domain';
          setUnauthorizedDomain({
            domain: currentDomain,
            projectId: 'gen-lang-client-0634932642',
            firebaseSettingsUrl:
              'https://console.firebase.google.com/project/gen-lang-client-0634932642/authentication/settings',
            gcpCredentialsUrl:
              'https://console.cloud.google.com/apis/credentials?project=gen-lang-client-0634932642',
          });
          setAuthNotice(
            `Domain authorization required: "${currentDomain}" is not yet registered in Firebase Authentication settings.`
          );
        } else {
          setAuthNotice(
            err instanceof Error && err.message
              ? `Google sign-in failed: ${err.message}`
              : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
          );
        }
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setDriveError(null);
    await googleDriveSignOut();
    setDriveUser(null);
    setDriveToken(null);
    setDriveFiles([]);
    setNeedsAuth(true);
  };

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
      setPendingRestore({ verified, diff, sourceLabel });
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
        reason: 'Pre-import rollback snapshot',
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
        `Restored workspace from ${pendingRestore.sourceLabel} (exported ${pendingRestore.diff.exportedAt}). Automatic pre-import rollback saved locally.`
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

  const handleSyncToDriveClick = async () => {
    if (!driveToken) return;
    setDriveError(null);
    setStatusMessage(null);
    const existingSyncFile = driveFiles.find(
      (f) => f.name === DRIVE_SYNC_FILENAME
    );
    if (existingSyncFile) {
      setConfirmDriveAction({ kind: 'overwrite', file: existingSyncFile });
      return;
    }

    setIsSyncingDrive(true);
    try {
      const bundle = await createPortableBackupBundle(state);
      const jsonContent = JSON.stringify(bundle, null, 2);
      const created = await createDriveSyncFile(
        driveToken,
        DRIVE_SYNC_FILENAME,
        jsonContent
      );
      setStatusMessage(
        `Created "${created.name}" in Google Drive with SHA-256 checksum.`
      );
      await refreshDriveFiles(driveToken);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveToken(null);
        setNeedsAuth(true);
        setAuthNotice(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Failed to sync to Google Drive.'
        );
      }
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleCreateDriveSnapshot = async () => {
    if (!driveToken) return;
    setDriveError(null);
    setStatusMessage(null);
    setIsSyncingDrive(true);
    try {
      const now = new Date();
      const stamp = `${now.toISOString().slice(0, 10)}-${String(
        now.getHours()
      ).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
      const snapshotName = `xeonium-backup-${stamp}.json`;
      const bundle = await createPortableBackupBundle(state);
      const jsonContent = JSON.stringify(bundle, null, 2);
      const created = await createDriveSyncFile(
        driveToken,
        snapshotName,
        jsonContent
      );
      setStatusMessage(`Saved snapshot "${created.name}" to Google Drive.`);
      await refreshDriveFiles(driveToken);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveToken(null);
        setNeedsAuth(true);
        setAuthNotice(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Failed to create snapshot in Google Drive.'
        );
      }
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleConfirmDriveModal = async () => {
    if (!confirmDriveAction || !driveToken) return;
    const action = confirmDriveAction;
    setConfirmDriveAction(null);
    setDriveError(null);
    setStatusMessage(null);

    if (action.kind === 'overwrite') {
      setIsSyncingDrive(true);
      try {
        const bundle = await createPortableBackupBundle(state);
        const jsonContent = JSON.stringify(bundle, null, 2);
        const updated = await updateDriveSyncFile(
          driveToken,
          action.file.id,
          jsonContent
        );
        setStatusMessage(
          `Updated "${updated.name}" in Google Drive (${new Date(
            updated.modifiedTime
          ).toLocaleString()}).`
        );
        await refreshDriveFiles(driveToken);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          setDriveToken(null);
          setNeedsAuth(true);
          setAuthNotice(err.message);
        } else {
          setDriveError(
            err instanceof Error
              ? err.message
              : 'Failed to update file in Google Drive.'
          );
        }
      } finally {
        setIsSyncingDrive(false);
      }
    } else {
      setDriveBusyFileId(action.file.id);
      try {
        await deleteDriveFile(driveToken, action.file.id);
        setStatusMessage(`Deleted "${action.file.name}" from Google Drive.`);
        await refreshDriveFiles(driveToken);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          setDriveToken(null);
          setNeedsAuth(true);
          setAuthNotice(err.message);
        } else {
          setDriveError(
            err instanceof Error
              ? err.message
              : 'Failed to delete file from Google Drive.'
          );
        }
      } finally {
        setDriveBusyFileId(null);
      }
    }
  };

  const handlePullFromDrive = async (file: DriveSyncFile) => {
    if (!driveToken) return;
    setDriveBusyFileId(file.id);
    setDriveError(null);
    setErrorMessage(null);
    try {
      const rawText = await downloadDriveFileText(driveToken, file.id);
      await inspectBackupText(rawText, `Google Drive (${file.name})`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveToken(null);
        setNeedsAuth(true);
        setAuthNotice(err.message);
      } else {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Failed to download backup from Google Drive.'
        );
      }
    } finally {
      setDriveBusyFileId(null);
    }
  };

  const primarySyncFile = driveFiles.find(
    (f) => f.name === DRIVE_SYNC_FILENAME
  );

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50 dark:bg-[#121214]">
      <div className="max-w-4xl mx-auto px-6 py-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Backup &amp; Google Drive Sync
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
            Your workspace stays local-first in IndexedDB. Export verified{' '}
            <code className="font-mono">.json</code> backups on your device or connect
            Google Drive to sync and restore across devices with your permission.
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

        {/* Restore Summary / Diff Preview Card (used identically for Local File & Google Drive restores) */}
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

        {/* Google Drive Sync Card */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                <Cloud className="w-4 h-4 text-slate-700 dark:text-zinc-200" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Google Drive Sync
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {needsAuth
                    ? 'Connect your Google account to save and restore app-managed Drive backups.'
                    : `Connected as ${driveUser?.email ?? driveUser?.displayName ?? 'Google Account'}`}
                </p>
              </div>
            </div>

            {!needsAuth && driveToken && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isLoadingFiles}
                  onClick={() => void refreshDriveFiles(driveToken)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg transition-colors disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`}
                  />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => void handleGoogleSignOut()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors"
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
              className="p-5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h4 className="text-xs font-semibold text-amber-950 dark:text-amber-100">
                      One-Time Setup: Authorize domain in Firebase Console
                    </h4>
                    <p className="text-xs text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                      Google OAuth requires this domain to be authorized in project{' '}
                      <code className="font-mono font-semibold px-1 py-0.5 bg-amber-100 dark:bg-amber-900/60 rounded">
                        {unauthorizedDomain.projectId}
                      </code>
                      . (The previous Error 400 <code className="font-mono">origin_mismatch</code> is now fixed by using your project's authorized Firebase Auth handler; only this 10-second domain approval remains).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUnauthorizedDomain(null)}
                  aria-label="Dismiss guide"
                  className="p-1 text-amber-700/60 hover:text-amber-950 dark:text-amber-400/60 dark:hover:text-amber-100 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 pt-1 pl-8">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-amber-950 dark:text-amber-200">
                    1. Copy your host domain:
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(unauthorizedDomain.domain)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-slate-800 dark:text-zinc-200 rounded-lg shadow-xs hover:bg-amber-50 dark:hover:bg-zinc-800 transition-colors"
                  >
                    {domainCopied === unauthorizedDomain.domain ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-300">Copied domain!</span>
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
                      className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-mono bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-slate-700 dark:text-zinc-300 rounded-lg shadow-xs hover:bg-amber-50 dark:hover:bg-zinc-800 transition-colors"
                    >
                      {domainCopied === 'run.app' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-emerald-700 dark:text-emerald-300">Copied run.app</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-slate-400" />
                          <span>or apex: run.app</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <span className="text-xs font-medium text-amber-950 dark:text-amber-200">
                    2. Add it to Authorized domains:
                  </span>
                  <a
                    href={unauthorizedDomain.firebaseSettingsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-900 text-white dark:bg-amber-400 dark:text-amber-950 rounded-lg hover:opacity-90 transition-opacity"
                  >
                    Open Firebase Auth Settings
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <span className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                    (Authentication &rarr; Settings &rarr; Authorized domains &rarr; Add domain)
                  </span>
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isLoggingIn}
                    onClick={() => void handleGoogleSignIn()}
                    className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium bg-white dark:bg-zinc-900 border border-amber-400 dark:border-amber-600 text-amber-950 dark:text-amber-100 hover:bg-amber-100/60 dark:hover:bg-zinc-800 rounded-lg transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoggingIn ? 'animate-spin' : ''}`} />
                    {isLoggingIn ? 'Retrying sign-in...' : 'I added the domain, Try Sign-In Again'}
                  </button>
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Offline export (.json) remains 100% functional without Google sign-in.
                  </span>
                </div>
              </div>
            </div>
          )}

          {driveError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-900 dark:text-rose-200"
            >
              <span>{driveError}</span>
              {driveToken && (
                <button
                  type="button"
                  onClick={() => void refreshDriveFiles(driveToken)}
                  className="px-2.5 py-1 text-xs font-medium bg-white dark:bg-zinc-900 border border-rose-300 dark:border-rose-800 rounded-md hover:bg-rose-100 dark:hover:bg-rose-900/40"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {isCheckingAuth ? (
            <div className="h-24 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse" />
          ) : needsAuth ? (
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 max-w-lg">
                <p className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                  Sync your Xeonium workspace with Google Drive
                </p>
                <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                  Signing in lets Xeonium create, update, and read only the sync and
                  backup files it manages in your Google Drive (<code className="font-mono">{DRIVE_SYNC_FILENAME}</code>).
                  Your local workspace remains stored offline in IndexedDB.
                </p>
              </div>

              <div className="flex flex-col items-end gap-2 shrink-0">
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
                <button
                  type="button"
                  onClick={() => {
                    const currentDomain =
                      typeof window !== 'undefined' ? window.location.hostname : 'current domain';
                    setUnauthorizedDomain({
                      domain: currentDomain,
                      projectId: 'gen-lang-client-0634932642',
                      firebaseSettingsUrl:
                        'https://console.firebase.google.com/project/gen-lang-client-0634932642/authentication/settings',
                      gcpCredentialsUrl:
                        'https://console.cloud.google.com/apis/credentials?project=gen-lang-client-0634932642',
                    });
                  }}
                  className="text-[11px] text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 underline"
                >
                  Domain authorization setup guide
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Primary Sync Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                <div className="text-xs text-slate-600 dark:text-zinc-300">
                  {primarySyncFile ? (
                    <span>
                      Cloud sync file{' '}
                      <code className="font-mono text-slate-900 dark:text-zinc-100">
                        {primarySyncFile.name}
                      </code>{' '}
                      last updated{' '}
                      <span className="font-mono">
                        {new Date(primarySyncFile.modifiedTime).toLocaleString()}
                      </span>
                    </span>
                  ) : (
                    <span>
                      No primary sync file in Google Drive yet. Push your current
                      workspace to create{' '}
                      <code className="font-mono">{DRIVE_SYNC_FILENAME}</code>.
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSyncingDrive}
                    onClick={() => void handleSyncToDriveClick()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg transition-colors disabled:opacity-50"
                  >
                    <CloudUpload className="w-3.5 h-3.5" />
                    {isSyncingDrive
                      ? 'Syncing...'
                      : primarySyncFile
                      ? 'Sync Up (Update Drive)'
                      : 'Sync Up to Drive'}
                  </button>

                  <button
                    type="button"
                    disabled={isSyncingDrive}
                    onClick={() => void handleCreateDriveSnapshot()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors disabled:opacity-50"
                  >
                    Save Snapshot Copy
                  </button>
                </div>
              </div>

              {/* Real Drive Files List */}
              {isLoadingFiles ? (
                <div className="space-y-2">
                  <div className="h-12 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse" />
                  <div className="h-12 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse" />
                </div>
              ) : driveFiles.length === 0 ? (
                <div className="text-center py-6 px-4 rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                  No Xeonium backup files found in Google Drive yet. Click{' '}
                  <strong>Sync Up to Drive</strong> to upload your first cloud backup.
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-zinc-800 rounded-xl divide-y divide-slate-200 dark:divide-zinc-800 overflow-hidden">
                  {driveFiles.map((file) => {
                    const busy = driveBusyFileId === file.id;
                    const sizeKb = file.size
                      ? `${Math.max(1, Math.round(Number(file.size) / 1024))} KB`
                      : null;
                    return (
                      <div
                        key={file.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-zinc-900/60"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium font-mono text-slate-900 dark:text-zinc-100 truncate">
                            {file.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            Modified {new Date(file.modifiedTime).toLocaleString()}
                            {sizeKb ? ` · ${sizeKb}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePullFromDrive(file)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-100 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg transition-colors disabled:opacity-50"
                          >
                            <CloudDownload className="w-3.5 h-3.5" />
                            {busy ? 'Downloading...' : 'Pull & Preview'}
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirmDriveAction({ kind: 'delete', file })
                            }
                            aria-label={`Delete ${file.name} from Google Drive`}
                            className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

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

      {/* Explicit Confirmation Modal for Drive Overwrite / Delete */}
      {confirmDriveAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-title"
          className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800">
              <h3
                id="drive-confirm-title"
                className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
              >
                {confirmDriveAction.kind === 'overwrite'
                  ? 'Overwrite Google Drive Sync File?'
                  : 'Delete File from Google Drive?'}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmDriveAction(null)}
                aria-label="Close confirmation dialog"
                className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
              {confirmDriveAction.kind === 'overwrite' ? (
                <>
                  <p>
                    This will replace{' '}
                    <code className="font-mono text-slate-900 dark:text-zinc-100">
                      {confirmDriveAction.file.name}
                    </code>{' '}
                    in Google Drive (last modified{' '}
                    {new Date(confirmDriveAction.file.modifiedTime).toLocaleString()})
                    with your current local workspace:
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
                  Are you sure you want to delete{' '}
                  <code className="font-mono text-slate-900 dark:text-zinc-100">
                    {confirmDriveAction.file.name}
                  </code>{' '}
                  from Google Drive? This action cannot be undone.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40">
              <button
                type="button"
                onClick={() => setConfirmDriveAction(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDriveModal()}
                className={`px-4 py-2 text-xs font-medium text-white rounded-lg ${
                  confirmDriveAction.kind === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200'
                }`}
              >
                {confirmDriveAction.kind === 'overwrite'
                  ? 'Overwrite in Drive'
                  : 'Delete File'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
