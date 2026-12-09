import { doc, getDocFromServer } from 'firebase/firestore';
import { adminApp, adminDb, app, db } from './firebase';

const ADMIN_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const env = import.meta.env as (Partial<ImportMetaEnv> & Record<string, string | undefined>) | undefined;

let unlockedUid: string | null = null;
let observingAdmin = false;
let adminIdleTimer: ReturnType<typeof setTimeout> | null = null;
let verifyingMemberSignIn = false;
const memberListeners = new Set<(signedIn: boolean) => void>();

function notifyMemberListeners(signedIn: boolean) {
  for (const listener of memberListeners) listener(signedIn);
}

function clearAdminIdleTimer() {
  if (adminIdleTimer !== null) {
    clearTimeout(adminIdleTimer);
    adminIdleTimer = null;
  }
}

function scheduleAdminIdleLock() {
  clearAdminIdleTimer();
  if (typeof window !== 'undefined') {
    adminIdleTimer = setTimeout(() => { void lockAdmin(); }, ADMIN_IDLE_TIMEOUT_MS);
  }
}

export const isSessionUnlocked = () => unlockedUid !== null;

export async function unlockAdmin(password: string) {
  const { getAuth, inMemoryPersistence, onAuthStateChanged, setPersistence, signInWithEmailAndPassword, signOut } = await import('firebase/auth');
  const auth = getAuth(adminApp);
  if (!observingAdmin) {
    observingAdmin = true;
    onAuthStateChanged(auth, user => {
      if (user?.uid !== unlockedUid) {
        unlockedUid = null;
        clearAdminIdleTimer();
      }
    });
  }
  unlockedUid = null;
  clearAdminIdleTimer();
  await setPersistence(auth, inMemoryPersistence);
  const email = env?.VITE_ADMIN_EMAIL || 'administrador@app-futsal.local';
  const { user } = await signInWithEmailAndPassword(auth, email, password);
  try {
    await user.getIdToken(true);
    const access = await getDocFromServer(doc(adminDb, 'accessControl', 'admin'));
    if (!access.exists() || access.data().uid !== user.uid) throw new Error('Administrador não autorizado.');
    unlockedUid = user.uid;
    scheduleAdminIdleLock();
  } catch (error) {
    await signOut(auth);
    throw error;
  }
}

export async function lockAdmin() {
  unlockedUid = null;
  clearAdminIdleTimer();
  try {
    const { getAuth, signOut } = await import('firebase/auth');
    const auth = getAuth(adminApp);
    if (auth.currentUser) await signOut(auth);
  } catch {
    // ignore signOut errors during cleanup
  }
}

export async function signInMember(password: string) {
  const { browserLocalPersistence, getAuth, setPersistence, signInWithEmailAndPassword, signOut } = await import('firebase/auth');
  const auth = getAuth(app);
  await setPersistence(auth, browserLocalPersistence);
  const email = env?.VITE_MEMBER_EMAIL || 'pelada@app-futsal.local';
  verifyingMemberSignIn = true;
  let signedIn = false;
  try {
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    signedIn = true;
    await user.getIdToken(true);
    let authorized = false;
    let verificationError: unknown = null;
    try {
      const memberAccess = await getDocFromServer(doc(db, 'accessControl', 'member'));
      authorized = Boolean(memberAccess.exists() && memberAccess.data().uid === user.uid);
    } catch (error) {
      verificationError = error;
    }
    if (!authorized) {
      try {
        const adminAccess = await getDocFromServer(doc(db, 'accessControl', 'admin'));
        authorized = Boolean(adminAccess.exists() && adminAccess.data().uid === user.uid);
      } catch (error) {
        verificationError ??= error;
      }
    }
    if (!authorized) {
      if (verificationError) {
        console.warn('Falha ao validar acesso do grupo:', verificationError);
        throw verificationError;
      }
      throw new Error('Acesso não autorizado para este grupo.');
    }
    verifyingMemberSignIn = false;
    notifyMemberListeners(true);
  } catch (error) {
    if (signedIn) await signOut(auth).catch(() => {});
    verifyingMemberSignIn = false;
    notifyMemberListeners(false);
    throw error;
  }
}

export async function signOutMember() {
  try {
    const { getAuth, signOut } = await import('firebase/auth');
    await signOut(getAuth(app));
  } finally {
    await lockAdmin();
  }
}

export function observeMemberSession(onChange: (signedIn: boolean) => void): () => void {
  let cancelled = false;
  let unsubscribe = () => {};
  const wrapped = (signedIn: boolean) => {
    if (!cancelled) onChange(signedIn);
  };
  memberListeners.add(wrapped);
  void import('firebase/auth').then(({ getAuth, onAuthStateChanged }) => {
    if (cancelled) return;
    const auth = getAuth(app);
    unsubscribe = onAuthStateChanged(auth, user => {
      if (cancelled || verifyingMemberSignIn) return;
      wrapped(Boolean(user));
    });
  }).catch(() => {
    wrapped(false);
  });
  return () => {
    cancelled = true;
    memberListeners.delete(wrapped);
    unsubscribe();
  };
}
