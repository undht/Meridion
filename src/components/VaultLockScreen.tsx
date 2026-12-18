import React, { useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { EncryptedLocalVaultRecord } from '../core/indexedDb';
import type { WorkspaceState } from '../core/types';
import { unlockWorkspaceWithPassword } from '../core/vaultClient';

interface VaultLockScreenProps {
  lockedRecord: EncryptedLocalVaultRecord;
  onUnlocked: (state: WorkspaceState, username: string) => void;
  onEraseLockedVault: () => Promise<void>;
}

export const VaultLockScreen: React.FC<VaultLockScreenProps> = ({
  lockedRecord,
  onUnlocked,
  onEraseLockedVault,
}) => {
  const [username, setUsername] = useState(lockedRecord.username);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsDecrypting(true);
    try {
      const result = await unlockWorkspaceWithPassword(username, password);
      setPassword('');
      onUnlocked(result.state, result.username);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Decryption failed. Check your username and password.'
      );
    } finally {
      setIsDecrypting(false);
    }
  };

  return (
    <div
      data-testid="vault-lock-screen"
      className="min-h-screen w-screen bg-slate-50 dark:bg-[#121214] text-slate-900 dark:text-zinc-100 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 pt-6 pb-5 border-b border-slate-200 dark:border-zinc-800 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-100">
              Meridian Vault Locked
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
              Your workspace is encrypted with{' '}
              <span className="font-mono font-medium text-slate-700 dark:text-zinc-200">
                AES-256-GCM
              </span>
              . Enter your username and password to derive your key in memory and
              decrypt.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-900 dark:text-rose-200"
            >
              {errorMessage}
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="unlock-username"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Username
            </label>
            <input
              id="unlock-username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-zinc-300 font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="unlock-password"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Master Password
            </label>
            <div className="relative">
              <input
                id="unlock-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password to decrypt..."
                className="w-full pl-3 pr-10 py-2 text-sm bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-zinc-300"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 p-1"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isDecrypting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg transition-colors disabled:opacity-60"
          >
            {isDecrypting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Deriving key &amp; decrypting...
              </>
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                Decrypt &amp; Unlock Workspace
              </>
            )}
          </button>

          <div className="flex items-center gap-2 pt-2 text-[11px] text-slate-500 dark:text-zinc-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              Encrypted locally at{' '}
              {new Date(lockedRecord.updatedAt).toLocaleString()} · PBKDF2-SHA256
              310k rounds
            </span>
          </div>
        </form>

        <div className="px-6 py-3.5 bg-slate-50/70 dark:bg-zinc-950/60 border-t border-slate-200 dark:border-zinc-800">
          {!confirmErase ? (
            <button
              type="button"
              onClick={() => setConfirmErase(true)}
              className="text-xs text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
            >
              Forgot password? Reset local device workspace...
            </button>
          ) : (
            <div className="space-y-2">
              <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Zero-knowledge passwords cannot be recovered. Resetting removes
                  the encrypted local vault on this browser so you can start
                  fresh or sign in with another account.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmErase(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void onEraseLockedVault()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md"
                >
                  <Trash2 className="w-3 h-3" />
                  Erase Local Vault
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
