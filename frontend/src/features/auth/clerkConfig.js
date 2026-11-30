export function isClerkPublishableKey(value) {
  if (typeof value !== 'string') return false;
  const match = /^pk_(?:test|live)_([A-Za-z0-9+/_=-]+)$/.exec(value);
  if (!match) return false;
  try {
    return /^[a-z0-9.-]+\$$/i.test(atob(match[1].replaceAll('-', '+').replaceAll('_', '/')));
  } catch {
    return false;
  }
}

export function portalAccess({ isLoaded, isSignedIn, sessionId }) {
  if (!isLoaded) return 'loading';
  return isSignedIn === true && sessionId ? 'authenticated' : 'sign-in';
}

export function signOutToSignIn(signOut) {
  return signOut({ redirectUrl: '/sign-in' });
}
