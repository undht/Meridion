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
provider.setCustomParameters({
  prompt: 'select_account',
});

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
