import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useClerk } from '@clerk/react';
import { apiClient } from '../../services/apiClient.js';
import { createSessionApi, readApplicationProfile } from '../../services/sessionApi.js';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { signOutToSignIn } from './clerkConfig.js';

const SessionProfile = createContext(null);

export function useSessionProfile() {
  const session = useContext(SessionProfile);
  if (!session) throw new Error('Session profile requires a protected route');
  return session;
}

export function SignOutButton({ children = 'Sign out' }) {
  const { signOut } = useClerk();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function leave() {
    setBusy(true);
    setFailed(false);
    try {
      await signOutToSignIn(signOut);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" disabled={busy} onClick={leave}>{busy ? 'Signing out…' : children}</button>
      {failed && <p role="alert">Sign-out failed. Try again.</p>}
    </>
  );
}

const failures = {
  expired: 'Your session expired. Sign out and sign in again.',
  forbidden: 'Your account does not have access. Contact the CampusSync administrator.',
  conflict: 'Your account needs administrator review before it can be linked.',
  unavailable: 'CampusSync could not load your profile. Try again shortly.',
};

export function SessionProfileProvider({ getToken, children }) {
  const request = useMemo(() => createSessionApi(apiClient, getToken), [getToken]);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request('/core/me', { signal: controller.signal })
      .then(readApplicationProfile)
      .then((profile) => {
        if (!controller.signal.aborted) setResult({ profile });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ error: error.kind ?? 'unavailable' });
      });
    return () => controller.abort();
  }, [request, attempt]);

  if (!result) return <LoadingState />;
  if (result.error) {
    return (
      <section>
        <p role="alert">{failures[result.error] ?? failures.unavailable}</p>
        {result.error === 'unavailable' && (
          <button type="button" onClick={() => { setResult(null); setAttempt((n) => n + 1); }}>Try again</button>
        )}
        <SignOutButton>{result.error === 'expired' ? 'Sign in again' : 'Sign out'}</SignOutButton>
      </section>
    );
  }
  return <SessionProfile.Provider value={{ profile: result.profile, request, getToken }}>{children}</SessionProfile.Provider>;
}
