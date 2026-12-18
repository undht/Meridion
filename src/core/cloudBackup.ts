import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  CURRENT_SCHEMA_VERSION,
  computeBackupChecksum,
  stripDangerousKeys,
} from './security';
import type { BackupBundle, WorkspaceState } from './types';

export const DEFAULT_CLOUD_BACKUP_ID = 'latest';
export const DEFAULT_CLOUD_BACKUP_NAME = 'ExecutionOS-Backup.json';
const MAX_FIRESTORE_DOC_BYTES = 900_000; // Safe headroom under Firestore's 1 MB document limit
const VALID_BACKUP_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface CloudUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string | null;
}

export interface CloudBackupEntry {
  id: string;
  name: string;
  exportedAt: string;
  sha256Checksum: string;
  counts: {
    goalsCount: number;
    tasksCount: number;
    blocksCount: number;
    notesCount: number;
  };
}

export class UnauthorizedDomainError extends Error {
  public domain: string;
  public projectId: string;
  public firebaseSettingsUrl: string;

  constructor(domain: string, projectId: string) {
    super(
      `Domain "${domain}" is not yet in your Firebase Authorized Domains list for project "${projectId}".`
    );
    this.name = 'UnauthorizedDomainError';
    this.domain = domain;
    this.projectId = projectId;
    this.firebaseSettingsUrl = `https://console.firebase.google.com/project/${projectId}/authentication/settings`;
  }
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const provider = new GoogleAuthProvider();
provider.setCustomParameters({
  prompt: 'select_account',
});

let connectionChecked = false;
async function testConnection(): Promise<void> {
  if (connectionChecked) return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function toCloudUser(user: User): CloudUser {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

export function subscribeCloudAuth(
  onUserChange: (user: CloudUser | null) => void
): () => void {
  return onAuthStateChanged(auth, (fbUser) => {
    onUserChange(fbUser ? toCloudUser(fbUser) : null);
  });
}

async function ensureUserProfileDoc(fbUser: User): Promise<void> {
  const userPath = `users/${fbUser.uid}`;
  const userRef = doc(db, 'users', fbUser.uid);
  const email = (fbUser.email || 'user@example.com').slice(0, 320);
  const displayName = (
    fbUser.displayName ||
    email.split('@')[0] ||
    'Google User'
  ).slice(0, 120);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid: fbUser.uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else {
    try {
      await updateDoc(userRef, {
        email,
        displayName,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }
}

export async function signInWithGoogleAccount(): Promise<CloudUser> {
  try {
    const credential = await signInWithPopup(auth, provider);
    await ensureUserProfileDoc(credential.user);
    return toCloudUser(credential.user);
  } catch (err: unknown) {
    const fbErr = err as { code?: string; message?: string };
    const code = fbErr?.code ?? '';
    const msg = fbErr?.message ?? '';

    if (
      code === 'auth/unauthorized-domain' ||
      msg.includes('unauthorized-domain')
    ) {
      throw new UnauthorizedDomainError(
        typeof window !== 'undefined'
          ? window.location.hostname
          : 'current domain',
        firebaseConfig.projectId
      );
    }
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Google sign-in popup was closed before completion.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Popup was blocked by your browser. Please allow popups for this site and try again.'
      );
    }
    throw err;
  }
}

export async function signOutGoogleAccount(): Promise<void> {
  await signOut(auth);
}

/**
 * Pure helper: prepares a Firestore-safe native object (zero undefined values,
 * zero binary/base64 image blobs) paired with its canonical SHA-256 checksum.
 */
export async function buildCloudBackupPayload(
  ownerId: string,
  state: WorkspaceState,
  name: string = DEFAULT_CLOUD_BACKUP_NAME
): Promise<{
  ownerId: string;
  name: string;
  schemaVersion: number;
  exportedAt: string;
  sha256Checksum: string;
  counts: {
    goalsCount: number;
    tasksCount: number;
    blocksCount: number;
    notesCount: number;
  };
  data: WorkspaceState;
  images: [];
}> {
  // Recursively remove `undefined` fields (Firestore rejects undefined in maps) and strip dangerous keys
  const sanitizedData = stripDangerousKeys(
    JSON.parse(JSON.stringify(state))
  ) as WorkspaceState;

  const checksum = await computeBackupChecksum(sanitizedData, []);
  const safeName = (name.trim() || DEFAULT_CLOUD_BACKUP_NAME).slice(0, 120);

  const payload = {
    ownerId,
    name: safeName,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sha256Checksum: checksum,
    counts: {
      goalsCount: sanitizedData.goals.length,
      tasksCount: sanitizedData.tasks.length,
      blocksCount: sanitizedData.blocks.length,
      notesCount: sanitizedData.notes.length,
    },
    data: sanitizedData,
    images: [] as [],
  };

  const approxBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
  if (approxBytes > MAX_FIRESTORE_DOC_BYTES) {
    throw new Error(
      'Workspace data exceeds the 900 KB cloud backup document limit. Please use Local Backup (.json) download.'
    );
  }

  return payload;
}

/**
 * Pure helper: reconstructs a portable BackupBundle JSON string from a stored
 * Firestore WorkspaceBackup document so it can run through the exact same
 * zero-trust Zod + SHA-256 verification pipeline or be downloaded as a .json file.
 */
export function reconstructBackupBundleJson(docData: {
  schemaVersion: number;
  exportedAt: string;
  sha256Checksum: string;
  data: WorkspaceState;
  images?: BackupBundle['images'];
}): string {
  const bundle: BackupBundle = {
    schemaVersion: docData.schemaVersion,
    exportedAt: docData.exportedAt,
    sha256Checksum: docData.sha256Checksum,
    data: docData.data,
    images: Array.isArray(docData.images) ? docData.images : [],
  };
  return JSON.stringify(bundle, null, 2);
}

export async function exportBackupToGoogleAccount(
  state: WorkspaceState,
  options?: { backupId?: string; name?: string }
): Promise<CloudBackupEntry> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your Google account first.');
  }

  const backupId = options?.backupId || DEFAULT_CLOUD_BACKUP_ID;
  if (!VALID_BACKUP_ID_REGEX.test(backupId)) {
    throw new Error('Invalid cloud backup ID.');
  }

  await ensureUserProfileDoc(currentUser);

  const docPath = `users/${currentUser.uid}/backups/${backupId}`;
  const backupRef = doc(db, 'users', currentUser.uid, 'backups', backupId);
  const payload = await buildCloudBackupPayload(
    currentUser.uid,
    state,
    options?.name || DEFAULT_CLOUD_BACKUP_NAME
  );

  let existingSnap;
  try {
    existingSnap = await getDoc(backupRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(backupRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  } else {
    try {
      await updateDoc(backupRef, {
        name: payload.name,
        schemaVersion: payload.schemaVersion,
        exportedAt: payload.exportedAt,
        sha256Checksum: payload.sha256Checksum,
        counts: payload.counts,
        data: payload.data,
        images: payload.images,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  }

  return {
    id: backupId,
    name: payload.name,
    exportedAt: payload.exportedAt,
    sha256Checksum: payload.sha256Checksum,
    counts: payload.counts,
  };
}

export async function listGoogleAccountBackups(): Promise<CloudBackupEntry[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your Google account first.');
  }

  const collectionPath = `users/${currentUser.uid}/backups`;
  try {
    const q = query(
      collection(db, 'users', currentUser.uid, 'backups'),
      where('ownerId', '==', currentUser.uid),
      limit(20)
    );
    const snap = await getDocs(q);
    const entries: CloudBackupEntry[] = snap.docs.map((d) => {
      const raw = d.data() as {
        name?: string;
        exportedAt?: string;
        sha256Checksum?: string;
        counts?: CloudBackupEntry['counts'];
        updatedAt?: Timestamp;
      };
      return {
        id: d.id,
        name: raw.name || DEFAULT_CLOUD_BACKUP_NAME,
        exportedAt: raw.exportedAt || new Date().toISOString(),
        sha256Checksum: raw.sha256Checksum || '',
        counts: raw.counts || {
          goalsCount: 0,
          tasksCount: 0,
          blocksCount: 0,
          notesCount: 0,
        },
      };
    });

    entries.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt));
    return entries;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionPath);
  }
}

export async function downloadBackupBundleJsonFromCloud(
  backupId: string
): Promise<{ rawJson: string; name: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your Google account first.');
  }
  if (!VALID_BACKUP_ID_REGEX.test(backupId)) {
    throw new Error('Invalid cloud backup identifier.');
  }

  const docPath = `users/${currentUser.uid}/backups/${backupId}`;
  const backupRef = doc(db, 'users', currentUser.uid, 'backups', backupId);
  let snap;
  try {
    snap = await getDoc(backupRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (!snap.exists()) {
    throw new Error('Cloud backup document was not found.');
  }

  const raw = snap.data() as {
    name?: string;
    schemaVersion: number;
    exportedAt: string;
    sha256Checksum: string;
    data: WorkspaceState;
    images?: BackupBundle['images'];
  };

  return {
    name: raw.name || DEFAULT_CLOUD_BACKUP_NAME,
    rawJson: reconstructBackupBundleJson(raw),
  };
}

export async function deleteCloudBackup(backupId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your Google account first.');
  }
  if (!VALID_BACKUP_ID_REGEX.test(backupId)) {
    throw new Error('Invalid cloud backup identifier.');
  }

  const docPath = `users/${currentUser.uid}/backups/${backupId}`;
  try {
    await deleteDoc(doc(db, 'users', currentUser.uid, 'backups', backupId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
