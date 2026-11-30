import React from 'react';
import ReactDOM from 'react-dom/client';
import { ClerkProvider } from '@clerk/clerk-react';
import App from './App.jsx';
import './styles/index.css';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '';

function Root() {
  if (!publishableKey) {
    return <App clerkConfigured={false} />;
  }

  return (
    <ClerkProvider publishableKey={publishableKey}>
      <App clerkConfigured={true} />
    </ClerkProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
