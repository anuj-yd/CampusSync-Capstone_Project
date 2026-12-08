import { Navigate } from 'react-router-dom';
import { useAuth } from '@clerk/react';
import { LoadingState } from '../components/common/LoadingState.jsx';
import { SessionProfileProvider } from '../features/auth/SessionProfile.jsx';
import { portalAccess } from '../features/auth/clerkConfig.js';

/**
 * Protected route foundation.
 * Fails closed when Clerk is not configured or session is absent.
 */
function ClerkProtectedRoute({ children }) {
  const session = useAuth();
  const access = portalAccess(session);
  if (access === 'loading') return <LoadingState />;
  if (access === 'sign-in') return <Navigate to="/sign-in" replace />;
  const { sessionId, getToken } = session;
  return <SessionProfileProvider key={sessionId} getToken={getToken}>{children}</SessionProfileProvider>;
}

export function ProtectedRoute({ clerkConfigured, children }) {
  return clerkConfigured
    ? <ClerkProtectedRoute>{children}</ClerkProtectedRoute>
    : <Navigate to="/unauthorized" replace />;
}
