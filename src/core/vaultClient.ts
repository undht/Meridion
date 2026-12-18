import {
  decryptEnvelopeToWorkspace,
  deriveAccountKeys,
  encryptWorkspaceToEnvelope,
  generateSaltBase64,
  normalizeUsername,
  type DecryptedVaultPayload,
  type EncryptedVaultEnvelope,
} from './e2eeCrypto';
import {
  clearEncryptedLocalVault,
  clearPlaintextWorkspaceData,
  loadEncryptedLocalVault,
  saveEncryptedLocalVault,
  saveWorkspaceStateImmediate,
  type EncryptedLocalVaultRecord,
} from './indexedDb';
import type { WorkspaceState } from './types';

export const DEFAULT_VAULT_ID = 'primary';
export const DEFAULT_VAULT_LABEL = 'Primary Vault';

export interface ActiveVaultSession {
  username: string;
  kdfSaltBase64: string;
  bearerToken: string;
  expiresAt: string;
  vaultKey: CryptoKey;
}

export interface VaultSessionSummary {
  username: string;
  expiresAt: string;
}

export interface DecryptedVaultEntry {
  id: string;
  label: string;
  exportedAt: string;
  updatedAt: string;
  byteLength: number;
  sha256Checksum: string;
  counts: DecryptedVaultPayload['counts'];
  rawJson: string;
  decryptionError?: string;
}

// Held strictly in JS memory (never written to localStorage/sessionStorage)
let activeSession: ActiveVaultSession | null = null;
const sessionListeners = new Set<(session: VaultSessionSummary | null) => void>();

function notifySessionListeners(): void {
  const summary: VaultSessionSummary | null = activeSession
    ? { username: activeSession.username, expiresAt: activeSession.expiresAt }
    : null;
  for (const listener of sessionListeners) {
    listener(summary);
  }
}

export function getActiveVaultSessionSummary(): VaultSessionSummary | null {
  return activeSession
    ? { username: activeSession.username, expiresAt: activeSession.expiresAt }
    : null;
}

export function subscribeVaultSession(
  listener: (session: VaultSessionSummary | null) => void
): () => void {
  sessionListeners.add(listener);
  listener(getActiveVaultSessionSummary());
  return () => {
    sessionListeners.delete(listener);
  };
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export async function registerEncryptedAccount(
  rawUsername: string,
  password: string
): Promise<VaultSessionSummary> {
  const username = normalizeUsername(rawUsername);
  const kdfSalt = generateSaltBase64(16);
  const derived = await deriveAccountKeys(username, password, kdfSalt);

  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: derived.username,
      kdfSalt: derived.kdfSaltBase64,
      authVerifier: derived.authVerifierBase64,
    }),
  });

  const payload = await parseApiJson<{
    username: string;
    token: string;
    expiresAt: string;
  }>(res);

  activeSession = {
    username: payload.username,
    kdfSaltBase64: kdfSalt,
    bearerToken: payload.token,
    expiresAt: payload.expiresAt,
    vaultKey: derived.vaultKey,
  };
  notifySessionListeners();

  return { username: payload.username, expiresAt: payload.expiresAt };
}

export async function signInEncryptedAccount(
  rawUsername: string,
  password: string
): Promise<VaultSessionSummary> {
  const username = normalizeUsername(rawUsername);
  const challengeRes = await fetch(
    `/api/auth/challenge?username=${encodeURIComponent(username)}`
  );
  const challenge = await parseApiJson<{
    username: string;
    kdfSalt: string;
    iterations: number;
  }>(challengeRes);

  const derived = await deriveAccountKeys(
    challenge.username,
    password,
    challenge.kdfSalt,
    challenge.iterations
  );

  const loginRes = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: derived.username,
      authVerifier: derived.authVerifierBase64,
    }),
  });

  const payload = await parseApiJson<{
    username: string;
    token: string;
    expiresAt: string;
  }>(loginRes);

  activeSession = {
    username: payload.username,
    kdfSaltBase64: challenge.kdfSalt,
    bearerToken: payload.token,
    expiresAt: payload.expiresAt,
    vaultKey: derived.vaultKey,
  };
  notifySessionListeners();

  return { username: payload.username, expiresAt: payload.expiresAt };
}

export async function signOutEncryptedAccount(): Promise<void> {
  const token = activeSession?.bearerToken;
  activeSession = null;
  notifySessionListeners();

  if (token) {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }
}

export async function saveWorkspaceToAccountVault(
  state: WorkspaceState,
  options?: { id?: string; label?: string }
): Promise<{ id: string; updatedAt: string; byteLength: number }> {
  if (!activeSession) {
    throw new Error('Sign in with your encrypted account first.');
  }

  const vaultId = options?.id || DEFAULT_VAULT_ID;
  const label = options?.label || DEFAULT_VAULT_LABEL;

  // Encrypt entire workspace client-side BEFORE network transmission
  const envelope = await encryptWorkspaceToEnvelope(
    activeSession.vaultKey,
    activeSession.username,
    state,
    label
  );

  const res = await fetch(`/api/vault/${encodeURIComponent(vaultId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${activeSession.bearerToken}`,
    },
    body: JSON.stringify(envelope),
  });

  return parseApiJson<{ id: string; updatedAt: string; byteLength: number }>(res);
}

interface RawServerVaultRow extends EncryptedVaultEnvelope {
  id: string;
  byteLength: number;
}

export async function listAndDecryptAccountVaults(): Promise<DecryptedVaultEntry[]> {
  if (!activeSession) {
    throw new Error('Sign in with your encrypted account first.');
  }

  const res = await fetch('/api/vault', {
    headers: {
      Authorization: `Bearer ${activeSession.bearerToken}`,
    },
  });

  const payload = await parseApiJson<{ username: string; vaults: RawServerVaultRow[] }>(
    res
  );

  const entries: DecryptedVaultEntry[] = [];
  for (const row of payload.vaults) {
    try {
      const decrypted = await decryptEnvelopeToWorkspace(
        activeSession.vaultKey,
        activeSession.username,
        {
          version: row.version,
          algorithm: row.algorithm,
          ivBase64: row.ivBase64,
          ciphertextBase64: row.ciphertextBase64,
          updatedAt: row.updatedAt,
        }
      );
      entries.push({
        id: row.id,
        label: decrypted.label,
        exportedAt: decrypted.exportedAt,
        updatedAt: row.updatedAt,
        byteLength: row.byteLength,
        sha256Checksum: decrypted.sha256Checksum,
        counts: decrypted.counts,
        rawJson: JSON.stringify(decrypted.bundle, null, 2),
      });
    } catch (err) {
      entries.push({
        id: row.id,
        label: `Encrypted Snapshot (${row.id})`,
        exportedAt: row.updatedAt,
        updatedAt: row.updatedAt,
        byteLength: row.byteLength,
        sha256Checksum: '',
        counts: { goalsCount: 0, tasksCount: 0, blocksCount: 0, notesCount: 0 },
        rawJson: '',
        decryptionError:
          err instanceof Error ? err.message : 'Unable to decrypt entry.',
      });
    }
  }

  return entries;
}

export async function deleteAccountVaultSnapshot(vaultId: string): Promise<void> {
  if (!activeSession) {
    throw new Error('Sign in with your encrypted account first.');
  }

  const res = await fetch(`/api/vault/${encodeURIComponent(vaultId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${activeSession.bearerToken}`,
    },
  });

  await parseApiJson<{ ok: boolean }>(res);
}

/**
 * Encrypts the current workspace with the active user's AES-256-GCM key,
 * stores only ciphertext in IndexedDB, deletes plaintext IndexedDB keys,
 * and wipes all keys + tokens from RAM.
 */
export async function lockWorkspaceWithActiveAccount(
  state: WorkspaceState
): Promise<string> {
  if (!activeSession) {
    throw new Error('Sign in or create an encrypted account before locking.');
  }

  const envelope = await encryptWorkspaceToEnvelope(
    activeSession.vaultKey,
    activeSession.username,
    state,
    'Locked Device Vault'
  );

  const record: EncryptedLocalVaultRecord = {
    username: activeSession.username,
    kdfSaltBase64: activeSession.kdfSaltBase64,
    version: envelope.version,
    algorithm: envelope.algorithm,
    ivBase64: envelope.ivBase64,
    ciphertextBase64: envelope.ciphertextBase64,
    updatedAt: envelope.updatedAt,
  };

  await saveEncryptedLocalVault(record);
  await clearPlaintextWorkspaceData();

  const lockedForUser = activeSession.username;
  await signOutEncryptedAccount();
  return lockedForUser;
}

/**
 * Unlocks a locked local encrypted vault (and authenticates with the server
 * when online) by deriving the AES-256-GCM key from the user's password.
 */
export async function unlockWorkspaceWithPassword(
  rawUsername: string,
  password: string
): Promise<{ state: WorkspaceState; username: string }> {
  const username = normalizeUsername(rawUsername);
  const localLocked = await loadEncryptedLocalVault();
  if (!localLocked) {
    throw new Error('No locked local vault found on this device.');
  }

  if (localLocked.username !== username) {
    throw new Error(
      `This device vault is encrypted for account "${localLocked.username}".`
    );
  }

  const derived = await deriveAccountKeys(
    username,
    password,
    localLocked.kdfSaltBase64
  );

  // Decrypt client-side AES-256-GCM local vault first; fails cleanly on wrong password
  const decrypted = await decryptEnvelopeToWorkspace(derived.vaultKey, username, {
    version: localLocked.version,
    algorithm: localLocked.algorithm,
    ivBase64: localLocked.ivBase64,
    ciphertextBase64: localLocked.ciphertextBase64,
    updatedAt: localLocked.updatedAt,
  });

  // Restore decrypted workspace to active IndexedDB store and clear lock gate
  await saveWorkspaceStateImmediate(decrypted.bundle.data);
  await clearEncryptedLocalVault();

  // Establish fresh Bearer session with the accounts database if available
  try {
    const loginRes = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: derived.username,
        authVerifier: derived.authVerifierBase64,
      }),
    });
    if (loginRes.ok) {
      const loginPayload = (await loginRes.json()) as {
        username: string;
        token: string;
        expiresAt: string;
      };
      activeSession = {
        username: loginPayload.username,
        kdfSaltBase64: localLocked.kdfSaltBase64,
        bearerToken: loginPayload.token,
        expiresAt: loginPayload.expiresAt,
        vaultKey: derived.vaultKey,
      };
      notifySessionListeners();
    }
  } catch {
    // Allow local unlock to succeed even if server session could not be refreshed
  }

  return { state: decrypted.bundle.data, username };
}
