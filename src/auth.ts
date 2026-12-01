import { doc, getDocFromServer } from 'firebase/firestore';
import { app, db } from './firebase';

let unlockedUid: string | null = null;
let observing = false;

export const isSessionUnlocked = () => unlockedUid !== null;

export async function unlockAdmin(password: string) {
  const { browserSessionPersistence, getAuth, onAuthStateChanged, setPersistence, signInWithEmailAndPassword, signOut } = await import('firebase/auth');
  const auth = getAuth(app);
  if (!observing) {
    observing = true;
    onAuthStateChanged(auth, user => {
      if (user?.uid !== unlockedUid) unlockedUid = null;
    });
  }
  unlockedUid = null;
  await setPersistence(auth, browserSessionPersistence);
  const email = import.meta.env.VITE_ADMIN_EMAIL || 'administrador@app-futsal.local';
  const { user } = await signInWithEmailAndPassword(auth, email, password);
  try {
    const access = await getDocFromServer(doc(db, 'accessControl', 'admin'));
    if (!access.exists() || access.data().uid !== user.uid) throw new Error('Administrador não autorizado.');
    unlockedUid = user.uid;
  } catch (error) {
    await signOut(auth);
    throw error;
  }
}
