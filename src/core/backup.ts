import { formatDateKey } from './cleanTime';
import { blobToBase64, sanitizeBase64BackupImage } from './imageSanitizer';
import { loadAllMediaRecords, saveMediaBlob } from './indexedDb';
import {
  CURRENT_SCHEMA_VERSION,
  computeBackupChecksum,
  parseAndVerifyBackupBundle,
} from './security';
import type { BackupBundle, EncodedBackupImage, WorkspaceState } from './types';

export async function createPortableBackupBundle(
  state: WorkspaceState
): Promise<BackupBundle> {
  const mediaRecords = await loadAllMediaRecords();
  const images: EncodedBackupImage[] = [];

  for (const record of mediaRecords) {
    // Only include referenced cover image (or small set of media blobs)
    if (state.personalization.coverImageId && record.id !== state.personalization.coverImageId) {
      continue;
    }
    const base64 = await blobToBase64(record.blob);
    images.push({
      id: record.id,
      mimeType: 'image/webp',
      base64,
    });
  }

  const sha256Checksum = await computeBackupChecksum(state, images);

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sha256Checksum,
    data: state,
    images,
  };
}

export async function downloadLocalBackupFile(state: WorkspaceState): Promise<string> {
  const bundle = await createPortableBackupBundle(state);
  const json = JSON.stringify(bundle, null, 2);
  const filename = `execution-os-backup-${formatDateKey(new Date())}.json`;

  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    // Revoke temporary Blob URL immediately after triggering download
    setTimeout(() => URL.revokeObjectURL(url), 100);
  }
  return filename;
}

export interface VerifiedBackupPreview {
  bundle: BackupBundle;
  sanitizedBlobs: Array<{ id: string; blob: Blob }>;
}

/**
 * Full zero-trust import verification pipeline used identically for BOTH
 * local .json file imports and Google Account cloud imports:
 * 1. Parse JSON & strip __proto__/constructor/prototype
 * 2. Strict Zod validation (reject unknown keys, enforce max lengths/array sizes)
 * 3. Cryptographic SHA-256 integrity verification
 * 4. Re-sanitize every embedded image through magic-byte checks + offscreen <canvas>
 */
export async function verifyAndSanitizeBackupText(
  rawJson: string
): Promise<VerifiedBackupPreview> {
  const bundle = await parseAndVerifyBackupBundle(rawJson);
  const sanitizedBlobs: Array<{ id: string; blob: Blob }> = [];

  for (const img of bundle.images) {
    const cleanWebp = await sanitizeBase64BackupImage(img.base64);
    sanitizedBlobs.push({ id: img.id, blob: cleanWebp });
  }

  return { bundle, sanitizedBlobs };
}

export async function persistSanitizedBackupImages(
  sanitizedBlobs: Array<{ id: string; blob: Blob }>
): Promise<void> {
  for (const item of sanitizedBlobs) {
    await saveMediaBlob(item.id, item.blob);
  }
}
