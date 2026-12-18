import { z } from 'zod';
import {
  CURRENT_SCHEMA_VERSION,
  WorkspaceStateSchema,
  computeBackupChecksum,
  parseAndVerifyBackupBundle,
  stripDangerousKeys,
} from './security';
import type { BackupBundle, WorkspaceState } from './types';

z.config({ jitless: true });

export const PBKDF2_ITERATIONS = 310_000;
export const USERNAME_REGEX = /^[a-z0-9_.-]{3,32}$/;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 256;

export const EncryptedVaultEnvelopeSchema = z
  .object({
    version: z.literal(1),
    algorithm: z.literal('AES-256-GCM'),
    ivBase64: z.string().min(12).max(64),
    ciphertextBase64: z.string().min(20).max(4_000_000),
    updatedAt: z.string().max(64),
  })
  .strict();

export type EncryptedVaultEnvelope = z.infer<typeof EncryptedVaultEnvelopeSchema>;

export interface DerivedAccountKeys {
  username: string;
  kdfSaltBase64: string;
  authVerifierBase64: string;
  vaultKey: CryptoKey;
}

export interface DecryptedVaultPayload {
  label: string;
  exportedAt: string;
  sha256Checksum: string;
  counts: {
    goalsCount: number;
    tasksCount: number;
    blocksCount: number;
    notesCount: number;
  };
  bundle: BackupBundle;
}

export function normalizeUsername(raw: string): string {
  const normalized = raw.trim().toLowerCase();
  if (!USERNAME_REGEX.test(normalized)) {
    throw new Error(
      'Username must be 3-32 characters using letters, numbers, dots, underscores, or hyphens.'
    );
  }
  return normalized;
}

export function validatePasswordStrength(password: string): void {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(
      `Password cannot exceed ${MAX_PASSWORD_LENGTH} characters.`
    );
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function generateSaltBase64(byteLength = 16): string {
  const salt = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(salt);
  return bytesToBase64(salt);
}

/**
 * Derives TWO domain-separated cryptographic outputs purely inside browser RAM:
 * 1. `authVerifierBase64` (256-bit): sent to `/api/auth/*` so the server hashes it with scrypt.
 *    The raw password never leaves the device.
 * 2. `vaultKey` (non-extractable AES-256-GCM CryptoKey): stays ONLY in RAM to encrypt/decrypt
 *    all workspace state locally before it ever touches the network or database.
 */
export async function deriveAccountKeys(
  rawUsername: string,
  password: string,
  kdfSaltBase64: string,
  iterations: number = PBKDF2_ITERATIONS
): Promise<DerivedAccountKeys> {
  const username = normalizeUsername(rawUsername);
  validatePasswordStrength(password);

  const saltBytes = base64ToBytes(kdfSaltBase64);
  if (saltBytes.byteLength < 16) {
    throw new Error('Invalid KDF salt length.');
  }

  const subtle = globalThis.crypto.subtle;
  const passwordKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  // Derive 512-bit master secret with PBKDF2-HMAC-SHA256
  const masterBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(saltBytes),
      iterations,
    },
    passwordKey,
    512
  );

  const hkdfKey = await subtle.importKey(
    'raw',
    masterBits,
    'HKDF',
    false,
    ['deriveBits', 'deriveKey']
  );

  const usernameAadSalt = new TextEncoder().encode(`meridian:user:${username}`);

  // Subkey A: Login verifier (never shares bits with the AES key)
  const authVerifierBits = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(usernameAadSalt),
      info: toArrayBuffer(new TextEncoder().encode('meridian:auth-verifier:v1')),
    },
    hkdfKey,
    256
  );

  // Subkey B: Non-extractable AES-256-GCM vault key (never leaves RAM)
  const vaultKey = await subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(usernameAadSalt),
      info: toArrayBuffer(new TextEncoder().encode('meridian:vault-aes-key:v1')),
    },
    hkdfKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt']
  );

  return {
    username,
    kdfSaltBase64,
    authVerifierBase64: bytesToBase64(new Uint8Array(authVerifierBits)),
    vaultKey,
  };
}

interface InnerEncryptedVaultJson {
  format: 'meridian-e2ee-v1';
  label: string;
  bundle: BackupBundle;
}

const InnerEncryptedVaultJsonSchema = z
  .object({
    format: z.literal('meridian-e2ee-v1'),
    label: z.string().trim().min(1).max(120),
    bundle: z.unknown(),
  })
  .strict();

/**
 * Encrypts a complete WorkspaceState bundle client-side using AES-256-GCM
 * with a fresh random 96-bit IV and Additional Authenticated Data bound to
 * the normalized username + format version.
 */
export async function encryptWorkspaceToEnvelope(
  vaultKey: CryptoKey,
  rawUsername: string,
  state: WorkspaceState,
  label = 'Primary Vault'
): Promise<EncryptedVaultEnvelope> {
  const username = normalizeUsername(rawUsername);
  const sanitizedState = WorkspaceStateSchema.parse(
    stripDangerousKeys(JSON.parse(JSON.stringify(state)))
  );

  const exportedAt = new Date().toISOString();
  const sha256Checksum = await computeBackupChecksum(sanitizedState, []);

  const inner: InnerEncryptedVaultJson = {
    format: 'meridian-e2ee-v1',
    label: (label.trim() || 'Primary Vault').slice(0, 120),
    bundle: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt,
      sha256Checksum,
      data: sanitizedState,
      images: [],
    },
  };

  const plaintextBytes = new TextEncoder().encode(JSON.stringify(inner));
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const aad = new TextEncoder().encode(`meridian:vault:v1:${username}`);

  const ciphertextBuffer = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    vaultKey,
    toArrayBuffer(plaintextBytes)
  );

  return {
    version: 1,
    algorithm: 'AES-256-GCM',
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(ciphertextBuffer)),
    updatedAt: exportedAt,
  };
}

/**
 * Decrypts and strictly validates an AES-256-GCM encrypted vault envelope
 * inside browser RAM. Fails cleanly on wrong password, tampered ciphertext,
 * or account-AAD mismatch.
 */
export async function decryptEnvelopeToWorkspace(
  vaultKey: CryptoKey,
  rawUsername: string,
  envelope: EncryptedVaultEnvelope
): Promise<DecryptedVaultPayload> {
  const username = normalizeUsername(rawUsername);
  const validEnv = EncryptedVaultEnvelopeSchema.parse(envelope);
  const iv = base64ToBytes(validEnv.ivBase64);
  if (iv.byteLength !== 12) {
    throw new Error('Invalid AES-GCM initialization vector length.');
  }
  const ciphertext = base64ToBytes(validEnv.ciphertextBase64);
  const aad = new TextEncoder().encode(`meridian:vault:v1:${username}`);

  let plaintextBuffer: ArrayBuffer;
  try {
    plaintextBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      vaultKey,
      toArrayBuffer(ciphertext)
    );
  } catch {
    throw new Error(
      'Unable to decrypt vault. Verify your password and account username.'
    );
  }

  const decodedText = new TextDecoder().decode(plaintextBuffer);
  const rawInner = stripDangerousKeys(JSON.parse(decodedText));
  const parsedInner = InnerEncryptedVaultJsonSchema.parse(rawInner);
  const verifiedBundle = await parseAndVerifyBackupBundle(
    JSON.stringify(parsedInner.bundle)
  );

  return {
    label: parsedInner.label,
    exportedAt: verifiedBundle.exportedAt,
    sha256Checksum: verifiedBundle.sha256Checksum,
    counts: {
      goalsCount: verifiedBundle.data.goals.length,
      tasksCount: verifiedBundle.data.tasks.length,
      blocksCount: verifiedBundle.data.blocks.length,
      notesCount: verifiedBundle.data.notes.length,
    },
    bundle: verifiedBundle,
  };
}
