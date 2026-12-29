import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import app from "./firebase";

// getAuth is called inside the functions, not at import time, so that
// `next build` also works on a machine without the Firebase env values.

/** Calls back with the signed-in user, or null. The browser remembers the login. */
export function listenToUser(callback) {
  return onAuthStateChanged(getAuth(app), callback);
}

export function signInOwner(email, password) {
  return signInWithEmailAndPassword(getAuth(app), email, password);
}

export function signOutOwner() {
  return signOut(getAuth(app));
}
