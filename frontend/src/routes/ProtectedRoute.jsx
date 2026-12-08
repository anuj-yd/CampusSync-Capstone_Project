import { Navigate } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';

/**
 * Protected route foundation.
 * Fails closed when Clerk is not configured or session is absent.
 */
export function ProtectedRoute({ clerkConfigured, children }) {
  if (!clerkConfigured) {
    return <Navigate to="/unauthorized" replace />;
  }
  return <ClerkProtectedRoute>{children}</ClerkProtectedRoute>;
}

function ClerkProtectedRoute({ children }) {
  const { isLoaded, isSignedIn } = useAuth();

  if (!isLoaded) {
    return <p role="status">Checking your sign-in...</p>;
  }
  if (!isSignedIn) {
    return <Navigate to="/unauthorized" replace />;
  }
  return children;
}
