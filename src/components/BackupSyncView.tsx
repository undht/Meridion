import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  FileUp,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  downloadLocalBackupFile,
  persistSanitizedBackupImages,
  verifyAndSanitizeBackupText,
  type VerifiedBackupPreview,
} from '../core/backup';
import { MIN_PASSWORD_LENGTH } from '../core/e2eeCrypto';
import {
  loadRollbackSnapshot,
  saveRollbackSnapshot,
} from '../core/indexedDb';
import { computeBackupDiff, type BackupDiffSummary } from '../core/store';
import type { RollbackSnapshot, WorkspaceState } from '../core/types';
import {
  DEFAULT_VAULT_ID,
  DEFAULT_VAULT_LABEL,
  type DecryptedVaultEntry,
  type VaultSessionSummary,
  deleteAccountVaultSnapshot,
  listAndDecryptAccountVaults,
  registerEncryptedAccount,
  saveWorkspaceToAccountVault,
  signInEncryptedAccount,
  signOutEncryptedAccount,
  subscribeVaultSession,
} from '../core/vaultClient';

interface BackupSyncViewProps {
  state: WorkspaceState;
  onRestoreState: (
    nextState: WorkspaceState,
    label: string
  ) => Promise<void> | void;
  onLockWorkspace: () => Promise<void>;
}

type VaultConfirmAction =
  | { kind: 'overwrite'; entry: DecryptedVaultEntry }
  | { kind: 'delete'; entry: DecryptedVaultEntry };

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

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupSyncView: React.FC<BackupSyncViewProps> = ({
  state,
  onRestoreState,
  onLockWorkspace,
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

  // Encrypted Account State (Zero-Knowledge AES-256-GCM + SQLite)
  const [session, setSession] = useState<VaultSessionSummary | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('signin');
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [vaultEntries, setVaultEntries] = useState<DecryptedVaultEntry[]>([]);
  const [isLoadingVaults, setIsLoadingVaults] = useState(false);
  const [vaultBusyAction, setVaultBusyAction] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] =
    useState<VaultConfirmAction | null>(null);

  useEffect(() => {
    void loadRollbackSnapshot().then((snap) => setRollback(snap));
  }, []);

  const refreshVaultEntries = useCallback(async () => {
    setIsLoadingVaults(true);
    setErrorMessage(null);
    try {
      const entries = await listAndDecryptAccountVaults();
      setVaultEntries(entries);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to load encrypted account backups.'
      );
    } finally {
      setIsLoadingVaults(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeVaultSession((nextSession) => {
      setSession(nextSession);
      if (nextSession) {
        setAuthError(null);
        void refreshVaultEntries();
      } else {
        setVaultEntries([]);
      }
    });
    return unsubscribe;
  }, [refreshVaultEntries]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setErrorMessage(null);
    setStatusMessage(null);

    if (authMode === 'register') {
      if (passwordInput.length < MIN_PASSWORD_LENGTH) {
        setAuthError(
          `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
        );
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setAuthError('Passwords do not match.');
        return;
      }
    }

    setIsAuthenticating(true);
    try {
      if (authMode === 'register') {
        const created = await registerEncryptedAccount(
          usernameInput,
          passwordInput
        );
        setPasswordInput('');
        setConfirmPasswordInput('');
        setStatusMessage(
          `Account "${created.username}" created. Your AES-256-GCM key is derived locally in browser RAM—only encrypted ciphertext is ever stored.`
        );
      } else {
        const signedIn = await signInEncryptedAccount(
          usernameInput,
          passwordInput
        );
        setPasswordInput('');
        setStatusMessage(
          `Signed in as "${signedIn.username}". Encrypted snapshots are decrypted locally with your key.`
        );
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Authentication failed.'
      );
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleSignOut = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    await signOutEncryptedAccount();
    setStatusMessage(
      'Signed out. Your encryption key and session token were wiped from memory.'
    );
  };

  const handleLockDeviceClick = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setVaultBusyAction('lock');
    try {
      await onLockWorkspace();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to lock encrypted vault.'
      );
    } finally {
      setVaultBusyAction(null);
    }
  };

  const handleLocalDownload = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const filename = await downloadLocalBackupFile(state);
      setStatusMessage(`Downloaded verified local backup "${filename}".`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to generate local backup.'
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

  const handleRequestSavePrimary = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const existingPrimary = vaultEntries.find((e) => e.id === DEFAULT_VAULT_ID);
    if (existingPrimary) {
      setConfirmAction({ kind: 'overwrite', entry: existingPrimary });
      return;
    }
    await executeEncryptedUpload(DEFAULT_VAULT_ID, DEFAULT_VAULT_LABEL);
  };

  const handleSaveSnapshotCopy = async () => {
    const now = new Date();
    const stamp = `${now.toISOString().slice(0, 10)}-${String(
      now.getHours()
    ).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(
      now.getSeconds()
    ).padStart(2, '0')}`;
    await executeEncryptedUpload(
      `snap_${stamp}`,
      `Snapshot ${stamp}`
    );
  };

  const executeEncryptedUpload = async (vaultId: string, label: string) => {
    setConfirmAction(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setVaultBusyAction('export');
    try {
      const saved = await saveWorkspaceToAccountVault(state, {
        id: vaultId,
        label,
      });
      setStatusMessage(
        `Encrypted workspace (${formatBytesCompact(
          saved.byteLength
        )} AES-256-GCM ciphertext) saved to "${session?.username}" account database.`
      );
      await refreshVaultEntries();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to encrypt and save vault.'
      );
    } finally {
      setVaultBusyAction(null);
    }
  };

  const handleConfirmModal = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    if (action.kind === 'overwrite') {
      await executeEncryptedUpload(action.entry.id, DEFAULT_VAULT_LABEL);
    } else {
      setConfirmAction(null);
      setErrorMessage(null);
      setStatusMessage(null);
      setVaultBusyAction(action.entry.id);
      try {
        await deleteAccountVaultSnapshot(action.entry.id);
        setStatusMessage(
          `Deleted encrypted snapshot "${action.entry.label}" from your account.`
        );
        await refreshVaultEntries();
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Failed to delete encrypted snapshot.'
        );
      } finally {
        setVaultBusyAction(null);
      }
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50 dark:bg-[#141416]">
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Backup &amp; Encrypted Account Sync
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
            Protect your workspace with a username &amp; password account where
            all data is encrypted client-side before upload, or export local{' '}
            <code className="font-mono">.json</code> backups offline.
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
                Local File Backup (.json)
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                Export or import a self-contained <code className="font-mono">.json</code>{' '}
                file with <code className="font-mono">sha256Checksum</code>, strict Zod
                validation, and WebP-sanitized cover media—100% offline.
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
                SHA-256 verified before restoring · auto-saves rollback snapshot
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

          {/* Column 2: Encrypted Account Database (Username + Password Zero-Knowledge Vault) */}
          <section
            data-testid="encrypted-account-vault-card"
            className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Encrypted Account Vault
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {session
                      ? `Unlocked as @${session.username} · AES-256-GCM active`
                      : 'Zero-knowledge account database · encrypted before leaving your device'}
                  </p>
                </div>
              </div>

              {session && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isLoadingVaults}
                    onClick={() => void refreshVaultEntries()}
                    aria-label="Refresh encrypted snapshots"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg transition-colors disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingVaults ? 'animate-spin' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>

            {!session ? (
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-4 space-y-4">
                {/* Sign In / Create Account Mode Switch */}
                <div
                  role="tablist"
                  aria-label="Account mode"
                  className="grid grid-cols-2 p-1 bg-slate-200/70 dark:bg-zinc-800 rounded-lg"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === 'signin'}
                    onClick={() => {
                      setAuthMode('signin');
                      setAuthError(null);
                    }}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      authMode === 'signin'
                        ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === 'register'}
                    onClick={() => {
                      setAuthMode('register');
                      setAuthError(null);
                    }}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      authMode === 'register'
                        ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-900 dark:text-rose-200"
                  >
                    {authError}
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleAuthSubmit(e)}
                  className="space-y-3"
                >
                  <div className="space-y-1">
                    <label
                      htmlFor="vault-username"
                      className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      Username
                    </label>
                    <input
                      id="vault-username"
                      type="text"
                      autoComplete="username"
                      required
                      minLength={3}
                      maxLength={32}
                      value={usernameInput}
                      onChange={(e) => setUsernameInput(e.target.value)}
                      placeholder="e.g. alex.work"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-zinc-300 font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="vault-password"
                      className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="vault-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={
                          authMode === 'register'
                            ? 'new-password'
                            : 'current-password'
                        }
                        required
                        minLength={MIN_PASSWORD_LENGTH}
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder={`Minimum ${MIN_PASSWORD_LENGTH} characters`}
                        className="w-full pl-3 pr-9 py-2 text-xs bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-zinc-300"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={
                          showPassword ? 'Hide password' : 'Show password'
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 p-1"
                      >
                        {showPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {authMode === 'register' && (
                    <div className="space-y-1">
                      <label
                        htmlFor="vault-confirm-password"
                        className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
                      >
                        Confirm Password
                      </label>
                      <input
                        id="vault-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={MIN_PASSWORD_LENGTH}
                        value={confirmPasswordInput}
                        onChange={(e) => setConfirmPasswordInput(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-zinc-300"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isAuthenticating}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg transition-colors disabled:opacity-60"
                  >
                    {isAuthenticating ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Deriving keys (PBKDF2-SHA256)...
                      </>
                    ) : authMode === 'register' ? (
                      <>
                        <UserPlus className="w-3.5 h-3.5" />
                        Create Encrypted Account
                      </>
                    ) : (
                      <>
                        <KeyRound className="w-3.5 h-3.5" />
                        Sign In &amp; Unlock Vault
                      </>
                    )}
                  </button>
                </form>

                <div className="flex items-start gap-2 pt-2 border-t border-slate-200/80 dark:border-zinc-800 text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Zero-knowledge guarantee: your password derives keys in
                    browser RAM only. The database stores salted verifiers and
                    AES-256-GCM ciphertext—forgotten passwords cannot be reset.
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Primary Vault Actions */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={vaultBusyAction !== null}
                    onClick={() => void handleRequestSavePrimary()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {vaultBusyAction === 'export' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudUpload className="w-3.5 h-3.5" />
                    )}
                    Encrypt &amp; Save to Account
                  </button>

                  <button
                    type="button"
                    disabled={vaultBusyAction !== null}
                    onClick={() => void handleSaveSnapshotCopy()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Save Encrypted Snapshot
                  </button>

                  <button
                    type="button"
                    disabled={vaultBusyAction !== null}
                    onClick={() => void handleLockDeviceClick()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-950/70 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Lock Device Vault
                  </button>
                </div>

                {/* Encrypted Snapshots List */}
                {isLoadingVaults ? (
                  <div className="space-y-2">
                    <div className="h-12 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse" />
                    <div className="h-12 rounded-lg bg-slate-100 dark:bg-zinc-800/70 animate-pulse" />
                  </div>
                ) : vaultEntries.length === 0 ? (
                  <div className="text-center py-6 px-4 rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    No encrypted backups saved in @{session.username} yet. Click{' '}
                    <strong>Encrypt &amp; Save to Account</strong> above to
                    encrypt your workspace and upload it.
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-[11px] font-medium text-slate-600 dark:text-zinc-400 flex items-center justify-between">
                      <span>Encrypted snapshots in database</span>
                      <span className="font-mono tabular-nums">
                        {vaultEntries.length} saved
                      </span>
                    </div>
                    <ul className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-60 overflow-y-auto">
                      {vaultEntries.map((entry) => {
                        const busy = vaultBusyAction === entry.id;
                        return (
                          <li
                            key={entry.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-zinc-800/60"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
                                {entry.label}
                              </div>
                              {entry.decryptionError ? (
                                <div className="text-[11px] text-rose-600 dark:text-rose-400">
                                  {entry.decryptionError}
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                                  {new Date(entry.exportedAt).toLocaleString()} ·{' '}
                                  {entry.counts.goalsCount}G /{' '}
                                  {entry.counts.tasksCount}T /{' '}
                                  {entry.counts.blocksCount}B ·{' '}
                                  {formatBytesCompact(entry.byteLength)}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={
                                  vaultBusyAction !== null ||
                                  !!entry.decryptionError
                                }
                                onClick={() =>
                                  void inspectBackupText(
                                    entry.rawJson,
                                    `Encrypted Vault (${entry.label})`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                              >
                                <CloudDownload className="w-3 h-3" />
                                {busy ? 'Decrypting...' : 'Restore'}
                              </button>

                              <button
                                type="button"
                                disabled={
                                  vaultBusyAction !== null ||
                                  !!entry.decryptionError
                                }
                                onClick={() => {
                                  triggerJsonDownload(
                                    entry.rawJson,
                                    `meridian-${session.username}-${entry.id}.json`
                                  );
                                  setStatusMessage(
                                    `Downloaded decrypted "${entry.label}" as .json.`
                                  );
                                }}
                                title="Download decrypted JSON file"
                                aria-label={`Download ${entry.label} as JSON`}
                                className="p-1.5 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-md disabled:opacity-50"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                disabled={vaultBusyAction !== null}
                                onClick={() =>
                                  setConfirmAction({ kind: 'delete', entry })
                                }
                                aria-label={`Delete ${entry.label}`}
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
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vault-confirm-title"
          className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800">
              <h3
                id="vault-confirm-title"
                className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
              >
                {confirmAction.kind === 'overwrite'
                  ? 'Overwrite Primary Encrypted Vault?'
                  : 'Delete Encrypted Snapshot?'}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                aria-label="Close dialog"
                className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
              {confirmAction.kind === 'overwrite' ? (
                <>
                  <p>
                    Encrypt and replace{' '}
                    <code className="font-mono text-slate-900 dark:text-zinc-100">
                      {confirmAction.entry.label}
                    </code>{' '}
                    (saved{' '}
                    {new Date(
                      confirmAction.entry.exportedAt
                    ).toLocaleString()}
                    ) with your current workspace?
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
                    {confirmAction.entry.label}
                  </code>{' '}
                  from your encrypted account database? This action cannot be
                  undone.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
              >
                Cancel
              </button>
              {confirmAction.kind === 'overwrite' && (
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
                onClick={() => void handleConfirmModal()}
                className={`px-4 py-2 text-xs font-medium text-white rounded-lg ${
                  confirmAction.kind === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200'
                }`}
              >
                {confirmAction.kind === 'overwrite'
                  ? 'Encrypt & Overwrite'
                  : 'Delete Snapshot'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
