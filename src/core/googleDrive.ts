import type { BackupBundle } from './types';

export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DEFAULT_DRIVE_BACKUP_FILENAME = 'ExecutionOS-Backup.json';
const MAX_DRIVE_DOWNLOAD_BYTES = 15 * 1024 * 1024; // 15 MB defensive cap
const DRIVE_FILE_ID_REGEX = /^[A-Za-z0-9_-]{8,128}$/;

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleIdentityGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (response: GisTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => GisTokenClient;
      revoke?: (token: string, done?: () => void) => void;
    };
  };
}

export interface DriveBackupFileEntry {
  id: string;
  name: string;
  modifiedTime: string;
  sizeBytes: number | null;
}

// Keep OAuth access tokens strictly in JS memory — never write tokens to IndexedDB/localStorage.
let memoryToken: {
  clientId: string;
  accessToken: string;
  expiresAtMs: number;
} | null = null;

let gisLoadPromise: Promise<void> | null = null;

export function validateGoogleClientId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(
      'Enter your Google Cloud OAuth Web Client ID first (see the Setup guide below).'
    );
  }
  if (
    trimmed.length > 160 ||
    !/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(trimmed)
  ) {
    throw new Error(
      'Invalid Google OAuth Client ID format. Expected something ending in ".apps.googleusercontent.com".'
    );
  }
  return trimmed;
}

/**
 * Lazily injects Google Identity Services ONLY when the user explicitly triggers
 * a Google Drive action. Zero external network traffic happens until then.
 */
function ensureGisScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Drive sync is only available in a browser.'));
  }

  const googleGlobal = (window as unknown as { google?: GoogleIdentityGlobal }).google;
  if (googleGlobal?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }

  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(new Error('Failed to load Google Identity Services script.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(
        new Error(
          'Could not reach accounts.google.com. Check your internet connection and try again.'
        )
      );
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestDriveAccessToken(
  rawClientId: string,
  forceConsent = false
): Promise<string> {
  const clientId = validateGoogleClientId(rawClientId);

  if (
    !forceConsent &&
    memoryToken &&
    memoryToken.clientId === clientId &&
    Date.now() < memoryToken.expiresAtMs - 60_000
  ) {
    return memoryToken.accessToken;
  }

  await ensureGisScriptLoaded();

  const oauth2 = (window as unknown as { google?: GoogleIdentityGlobal }).google
    ?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('Google OAuth client failed to initialize.');
  }

  return new Promise<string>((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                response.error ||
                'Google authorization was not granted.'
            )
          );
          return;
        }
        const expiresInSec =
          typeof response.expires_in === 'number' && response.expires_in > 0
            ? response.expires_in
            : 3500;
        memoryToken = {
          clientId,
          accessToken: response.access_token,
          expiresAtMs: Date.now() + expiresInSec * 1000,
        };
        resolve(response.access_token);
      },
      error_callback: (err) => {
        if (err.type === 'popup_closed') {
          reject(new Error('Google sign-in popup was closed before completion.'));
          return;
        }
        if (err.type === 'popup_failed_to_open') {
          reject(
            new Error(
              'Popup was blocked by your browser. Allow popups for this site and try again.'
            )
          );
          return;
        }
        reject(new Error(err.message || 'Google authorization error.'));
      },
    });

    tokenClient.requestAccessToken({
      prompt: forceConsent ? 'consent' : '',
    });
  });
}

export function hasActiveDriveMemoryToken(clientId: string): boolean {
  return (
    memoryToken !== null &&
    memoryToken.clientId === clientId.trim() &&
    Date.now() < memoryToken.expiresAtMs - 60_000
  );
}

export function clearGoogleDriveMemorySession(): void {
  const tokenToRevoke = memoryToken?.accessToken;
  memoryToken = null;
  if (!tokenToRevoke || typeof window === 'undefined') return;
  const revoke = (window as unknown as { google?: GoogleIdentityGlobal }).google
    ?.accounts?.oauth2?.revoke;
  if (typeof revoke === 'function') {
    try {
      revoke(tokenToRevoke, () => {
        // Token revoked client-side
      });
    } catch {
      // Ignore revoke errors offline
    }
  }
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (res.status === 401) {
    memoryToken = null;
    throw new Error(
      'Google Drive session expired. Click the button again to re-authorize.'
    );
  }
  return res;
}

/**
 * Lists JSON backup files created/opened by Meridian under the least-privilege
 * drive.file scope. Cannot access any unrelated user files on Google Drive.
 */
export async function listAppDriveBackups(
  clientId: string
): Promise<DriveBackupFileEntry[]> {
  const accessToken = await requestDriveAccessToken(clientId);
  const query = encodeURIComponent(
    "mimeType='application/json' and trashed=false"
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,size)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&orderBy=modifiedTime%20desc&pageSize=20&fields=${fields}`;

  const res = await driveFetch(url, accessToken);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Google Drive list failed (${res.status}). ${errText.slice(0, 180)}`
    );
  }

  const data = (await res.json()) as {
    files?: Array<{
      id?: string;
      name?: string;
      modifiedTime?: string;
      size?: string;
    }>;
  };

  const files = Array.isArray(data.files) ? data.files : [];
  return files
    .filter(
      (f): f is { id: string; name: string; modifiedTime: string; size?: string } =>
        typeof f.id === 'string' &&
        DRIVE_FILE_ID_REGEX.test(f.id) &&
        typeof f.name === 'string'
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      modifiedTime:
        typeof f.modifiedTime === 'string' ? f.modifiedTime : new Date().toISOString(),
      sizeBytes: f.size ? Number.parseInt(f.size, 10) || null : null,
    }));
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  jsonContent: string
): { contentType: string; body: string } {
  const boundary = `meridian_boundary_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  const delimiter = `--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const body =
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    '\r\n' +
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    jsonContent +
    closeDelimiter;

  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body,
  };
}

/**
 * Uploads or updates ExecutionOS-Backup.json in Google Drive using Drive v3 multipart upload.
 */
export async function uploadBackupToGoogleDrive(
  clientId: string,
  bundle: BackupBundle,
  options?: {
    existingFileId?: string | null;
    fileName?: string;
  }
): Promise<{ fileId: string; fileName: string; syncedAt: string }> {
  const accessToken = await requestDriveAccessToken(clientId);
  const fileName = options?.fileName || DEFAULT_DRIVE_BACKUP_FILENAME;
  const jsonContent = JSON.stringify(bundle, null, 2);

  const validExistingId =
    options?.existingFileId && DRIVE_FILE_ID_REGEX.test(options.existingFileId)
      ? options.existingFileId
      : null;

  const attemptUpload = async (targetFileId: string | null) => {
    const metadata: Record<string, unknown> = {
      name: fileName,
      mimeType: 'application/json',
      description: 'Meridian Personal Execution OS portable backup bundle (SHA-256 verified)',
    };
    const { contentType, body } = buildMultipartBody(metadata, jsonContent);

    const url = targetFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
          targetFileId
        )}?uploadType=multipart&fields=id,name,modifiedTime`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime';

    return driveFetch(url, accessToken, {
      method: targetFileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': contentType,
      },
      body,
    });
  };

  let res = await attemptUpload(validExistingId);
  // If previously tracked file was deleted in Google Drive, transparently create a new file
  if (res.status === 404 && validExistingId) {
    res = await attemptUpload(null);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Google Drive upload failed (${res.status}). ${errText.slice(0, 180)}`
    );
  }

  const uploaded = (await res.json()) as {
    id?: string;
    name?: string;
    modifiedTime?: string;
  };
  if (!uploaded.id) {
    throw new Error('Google Drive returned an incomplete upload response.');
  }

  return {
    fileId: uploaded.id,
    fileName: uploaded.name || fileName,
    syncedAt: uploaded.modifiedTime || new Date().toISOString(),
  };
}

/**
 * Downloads raw backup JSON text from Google Drive so it can pass through the
 * exact same zero-trust Zod + SHA-256 + <canvas> verification pipeline as local files.
 */
export async function downloadDriveBackupText(
  clientId: string,
  fileId: string
): Promise<string> {
  if (!DRIVE_FILE_ID_REGEX.test(fileId)) {
    throw new Error('Invalid Google Drive file identifier.');
  }
  const accessToken = await requestDriveAccessToken(clientId);
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media`;

  const res = await driveFetch(url, accessToken);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Google Drive download failed (${res.status}). ${errText.slice(0, 180)}`
    );
  }

  const contentLength = res.headers.get('content-length');
  if (contentLength && Number.parseInt(contentLength, 10) > MAX_DRIVE_DOWNLOAD_BYTES) {
    throw new Error('Backup file exceeds the 15 MB safety limit.');
  }

  const text = await res.text();
  if (text.length > MAX_DRIVE_DOWNLOAD_BYTES) {
    throw new Error('Backup file exceeds the 15 MB safety limit.');
  }
  return text;
}
