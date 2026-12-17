import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;
export const DRIVE_SYNC_FILENAME = 'xeonium-workspace-sync.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

export interface DriveUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string | null;
}

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export class UnauthorizedDomainError extends Error {
  public domain: string;
  public projectId: string;
  public firebaseSettingsUrl: string;
  public gcpCredentialsUrl: string;

  constructor(domain: string, projectId: string) {
    super(
      `Domain "${domain}" is not authorized for Google Sign-In in project "${projectId}".`
    );
    this.name = 'UnauthorizedDomainError';
    this.domain = domain;
    this.projectId = projectId;
    this.firebaseSettingsUrl = `https://console.firebase.google.com/project/${projectId}/authentication/settings`;
    this.gcpCredentialsUrl = `https://console.cloud.google.com/apis/credentials?project=${projectId}`;
  }
}

export interface DriveSyncFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
  mimeType?: string;
}

// In-memory OAuth access token and user cache only (never stored in localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedUser: DriveUser | null = null;

type AuthChangeCallback = (user: DriveUser | null, token: string | null) => void;
const authChangeListeners = new Set<AuthChangeCallback>();

function notifyAuthChange(user: DriveUser | null, token: string | null) {
  cachedUser = user;
  cachedAccessToken = token;
  for (const listener of authChangeListeners) {
    try {
      listener(user, token);
    } catch {
      // Ignore listener error
    }
  }
}

// Ensure Google Identity Services script is available
async function ensureGisLoaded(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if ((window as any).google?.accounts?.oauth2) return true;

  return new Promise((resolve) => {
    const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve(Boolean((window as any).google?.accounts?.oauth2));
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    } else {
      let checks = 0;
      const interval = setInterval(() => {
        checks++;
        if ((window as any).google?.accounts?.oauth2) {
          clearInterval(interval);
          resolve(true);
        } else if (checks > 25) {
          clearInterval(interval);
          resolve(false);
        }
      }, 80);
    }
  });
}

// Direct Google Identity Services (GIS) token client request
async function signInWithGis(clientId: string): Promise<{ user: DriveUser; accessToken: string }> {
  const google = (window as any).google;
  if (!google?.accounts?.oauth2) {
    throw new Error('Google Identity Services not initialized.');
  }

  return new Promise((resolve, reject) => {
    try {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: `${SCOPES.join(' ')} https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile`,
        callback: async (resp: {
          access_token?: string;
          error?: string;
          error_description?: string;
        }) => {
          if (resp.error) {
            if (resp.error === 'origin_mismatch') {
              reject(
                new UnauthorizedDomainError(
                  typeof window !== 'undefined' ? window.location.hostname : 'current domain',
                  firebaseConfig.projectId
                )
              );
            } else if (resp.error === 'popup_closed_by_user') {
              reject(new Error('Sign-in cancelled (popup closed).'));
            } else {
              reject(
                new Error(
                  resp.error_description || `Google Sign-In returned error "${resp.error}".`
                )
              );
            }
            return;
          }

          if (!resp.access_token) {
            reject(new Error('No access token received from Google.'));
            return;
          }

          const accessToken = resp.access_token;
          let email: string | null = null;
          let displayName: string | null = null;
          let photoURL: string | null = null;
          let uid = 'google_user';

          try {
            const uRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (uRes.ok) {
              const uData = await uRes.json();
              email = uData.email ?? null;
              displayName = uData.name ?? null;
              photoURL = uData.picture ?? null;
              uid = uData.sub ?? uid;
            }
          } catch {
            // User info fetch failure is non-fatal
          }

          const user: DriveUser = {
            uid,
            email,
            displayName: displayName || (email ? email.split('@')[0] : 'Google Account'),
            photoURL,
          };
          resolve({ user, accessToken });
        },
        error_callback: (err: { type: string; message?: string }) => {
          if (err.type === 'popup_failed_to_open') {
            reject(
              new Error('Sign-in popup was blocked by your browser. Please allow popups for this site.')
            );
          } else {
            reject(new Error(err.message || `Google Sign-In failed: ${err.type}`));
          }
        },
      });

      client.requestAccessToken({ prompt: 'consent' });
    } catch (err) {
      reject(err);
    }
  });
}

export const initDriveAuth = (
  onAuthSuccess?: (user: DriveUser, token: string) => void,
  onAuthFailure?: () => void
) => {
  const listener: AuthChangeCallback = (user, token) => {
    if (user && token) {
      onAuthSuccess?.(user, token);
    } else {
      onAuthFailure?.();
    }
  };
  authChangeListeners.add(listener);

  // Also hook into Firebase auth state changes
  const unsubscribeFb = onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        cachedUser = {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          photoURL: user.photoURL,
        };
        onAuthSuccess?.(cachedUser, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        cachedUser = null;
        onAuthFailure?.();
      }
    } else if (!cachedAccessToken) {
      cachedUser = null;
      onAuthFailure?.();
    }
  });

  return () => {
    authChangeListeners.delete(listener);
    unsubscribeFb();
  };
};

export const googleDriveSignIn = async (): Promise<{
  user: DriveUser;
  accessToken: string;
}> => {
  isSigningIn = true;
  try {
    // 1. Try Google Identity Services (GIS) token client first
    const gisReady = await ensureGisLoaded();
    if (gisReady && firebaseConfig.oAuthClientId) {
      try {
        const result = await signInWithGis(firebaseConfig.oAuthClientId);
        notifyAuthChange(result.user, result.accessToken);
        return result;
      } catch (gisErr) {
        if (gisErr instanceof UnauthorizedDomainError) {
          throw gisErr;
        }
        // If GIS had a non-origin error or script issue, try Firebase Auth fallback
        console.warn('GIS token client skipped, falling back to Firebase popup:', gisErr);
      }
    }

    // 2. Fallback to Firebase Auth popup
    try {
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Failed to obtain Google Drive access token from Firebase Auth.');
      }
      const user: DriveUser = {
        uid: result.user.uid,
        email: result.user.email,
        displayName: result.user.displayName,
        photoURL: result.user.photoURL,
      };
      notifyAuthChange(user, credential.accessToken);
      return { user, accessToken: credential.accessToken };
    } catch (fbErr: any) {
      const code = fbErr?.code || '';
      const msg = fbErr?.message || '';
      if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
        throw new UnauthorizedDomainError(
          typeof window !== 'undefined' ? window.location.hostname : 'current domain',
          firebaseConfig.projectId
        );
      }
      if (code === 'auth/popup-closed-by-user') {
        throw new Error('Sign-in cancelled (popup closed).');
      }
      if (code === 'auth/popup-blocked') {
        throw new Error('Popup was blocked by your browser. Please allow popups for this site.');
      }
      throw fbErr;
    }
  } finally {
    isSigningIn = false;
  }
};

export const getDriveAccessToken = (): string | null => cachedAccessToken;

export const clearDriveAccessToken = (): void => {
  cachedAccessToken = null;
  cachedUser = null;
  notifyAuthChange(null, null);
};

export const googleDriveSignOut = async (): Promise<void> => {
  clearDriveAccessToken();
  try {
    await auth.signOut();
  } catch {
    // Ignore signOut errors
  }
};

async function assertDriveResponse(res: Response, fallbackMsg: string): Promise<Response> {
  if (res.status === 401) {
    clearDriveAccessToken();
    throw new DriveAuthError();
  }
  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message ?? '';
    } catch {
      // Ignore parse failures
    }
    throw new Error(detail ? `${fallbackMsg}: ${detail}` : `${fallbackMsg} (HTTP ${res.status})`);
  }
  return res;
}

export async function listDriveSyncFiles(accessToken: string): Promise<DriveSyncFile[]> {
  const params = new URLSearchParams({
    spaces: 'drive',
    q: 'trashed = false',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime,size,mimeType)',
    pageSize: '25',
  });
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  await assertDriveResponse(res, 'Failed to list Google Drive sync files');
  const data = (await res.json()) as { files?: DriveSyncFile[] };
  return (data.files ?? []).filter((f) => f.name.endsWith('.json'));
}

export async function downloadDriveFileText(
  accessToken: string,
  fileId: string
): Promise<string> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  await assertDriveResponse(res, 'Failed to download file from Google Drive');
  return res.text();
}

export async function createDriveSyncFile(
  accessToken: string,
  fileName: string,
  jsonContent: string
): Promise<DriveSyncFile> {
  const boundary = `xeonium_sync_${Date.now().toString(36)}`;
  const metadata = JSON.stringify({
    name: fileName,
    mimeType: 'application/json',
  });
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonContent}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size,mimeType',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  await assertDriveResponse(res, 'Failed to create Google Drive sync file');
  return (await res.json()) as DriveSyncFile;
}

export async function updateDriveSyncFile(
  accessToken: string,
  fileId: string,
  jsonContent: string
): Promise<DriveSyncFile> {
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
      fileId
    )}?uploadType=media&fields=id,name,modifiedTime,size,mimeType`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: jsonContent,
    }
  );
  await assertDriveResponse(res, 'Failed to update Google Drive sync file');
  return (await res.json()) as DriveSyncFile;
}

export async function deleteDriveFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  await assertDriveResponse(res, 'Failed to delete file from Google Drive');
}
