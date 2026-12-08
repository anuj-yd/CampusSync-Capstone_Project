import React from 'react';
import ReactDOM from 'react-dom/client';
import { ClerkFailed, ClerkProvider } from '@clerk/react';
import App from './App.jsx';
import { isClerkPublishableKey } from './features/auth/clerkConfig.js';
import './styles/index.css';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '';

function Root() {
  if (!isClerkPublishableKey(publishableKey)) {
    return <App clerkConfigured={false} />;
  }

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInForceRedirectUrl="/portal"
      signUpForceRedirectUrl="/portal"
    >
      <ClerkFailed>
        <p role="alert">CampusSync could not load Clerk. Check your connection and reload.</p>
      </ClerkFailed>
      <App clerkConfigured={true} />
    </ClerkProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
