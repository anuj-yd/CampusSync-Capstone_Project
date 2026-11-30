import { Navigate } from 'react-router-dom';

/**
 * Protected route foundation.
 * Fails closed when Clerk is not configured or session is absent.
 */
export function ProtectedRoute({ clerkConfigured, isSignedIn = false, children }) {
  if (!clerkConfigured || !isSignedIn) {
    return <Navigate to="/unauthorized" replace />;
  }
  return children;
}
