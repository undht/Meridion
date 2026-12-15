import { useEffect, useState } from 'react';
import { MAX_IMAGE_RAW_BYTES, validateImageMagicBytes } from './security';

const MAX_DIMENSION_PX = 1600;
const WEBP_QUALITY = 0.82;

/**
 * Decodes an image Blob via ImageBitmap or Image element, draws onto an offscreen
 * HTMLCanvasElement (stripping EXIF metadata and any embedded polyglot payloads),
 * clamps dimensions to MAX_DIMENSION_PX, and re-encodes to compressed WebP Blob.
 */
async function reencodeViaCanvas(sourceBlob: Blob): Promise<Blob> {
  const objectUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image bytes.'));
      el.src = objectUrl;
    });

    const naturalWidth = img.naturalWidth;
    const naturalHeight = img.naturalHeight;
    if (naturalWidth <= 0 || naturalHeight <= 0) {
      throw new Error('Image has invalid dimensions.');
    }

    const scale = Math.min(
      1,
      MAX_DIMENSION_PX / Math.max(naturalWidth, naturalHeight)
    );
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable for image sanitization.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const webpBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (!b) {
            reject(new Error('Canvas failed to encode sanitized WebP image.'));
            return;
          }
          resolve(b);
        },
        'image/webp',
        WEBP_QUALITY
      );
    });

    return webpBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Full zero-trust pipeline for user-uploaded images:
 * 1. Check file size cap (5 MB)
 * 2. Verify exact magic bytes (PNG, JPEG, WebP)
 * 3. Re-encode through canvas to strip EXIF & embedded data -> compressed WebP Blob
 */
export async function sanitizeUploadedImage(file: File | Blob): Promise<Blob> {
  if (file.size > MAX_IMAGE_RAW_BYTES) {
    throw new Error('Image exceeds the 5 MB maximum upload size.');
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const verifiedMime = validateImageMagicBytes(bytes);
  const safeInputBlob = new Blob([bytes], { type: verifiedMime });
  return reencodeViaCanvas(safeInputBlob);
}

/**
 * Converts a WebP Blob to base64 (without data URI prefix) for portable JSON backups.
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Converts a base64 image from a backup bundle into a sanitized WebP Blob by verifying
 * magic bytes and re-encoding through an offscreen canvas (never trusting backup image bytes).
 */
export async function sanitizeBase64BackupImage(base64: string): Promise<Blob> {
  const binary = atob(base64);
  if (binary.length > MAX_IMAGE_RAW_BYTES) {
    throw new Error('Embedded backup image exceeds 5 MB limit.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const verifiedMime = validateImageMagicBytes(bytes);
  const rawBlob = new Blob([bytes], { type: verifiedMime });
  return reencodeViaCanvas(rawBlob);
}

/**
 * React hook that creates an Object URL for a Blob and guarantees revocation
 * whenever the Blob changes or the component unmounts (zero memory leaks).
 */
export function useSafeBlobUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => {
      URL.revokeObjectURL(created);
    };
  }, [blob]);

  return url;
}
