import { SignIn, SignUp, useAuth } from '@clerk/react';
import { Link, Navigate } from 'react-router-dom';
import { LoadingState } from '../../components/common/LoadingState.jsx';
import { SignOutButton, useSessionProfile } from './SessionProfile.jsx';

export function AuthUnavailable() {
  return <p role="alert">Sign-in is unavailable. Configure the CampusSync Clerk publishable key and restart the frontend.</p>;
}

export function ClerkAuthPage({ register }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <LoadingState />;
  if (isSignedIn) return <Navigate to="/portal" replace />;
  return register ? (
    <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
  ) : (
    <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" />
  );
}

export function PortalIdentity() {
  const { profile } = useSessionProfile();
  return (
    <section className="erp-card">
      <h1>Student portal</h1>
      <p>Signed in as <strong>{profile.name}</strong> ({profile.role}).</p>
      {profile.studentNo && <p>Student ID: <strong>{profile.studentNo}</strong></p>}
      <div className="erp-actions">
        {profile.role === 'STUDENT' && (
          <Link to="/admissions" className="erp-btn erp-btn-primary">Open Student Admissions</Link>
        )}
        {(profile.role === 'ADMISSION_OFFICER' || profile.role === 'ADMIN') && (
          <Link to="/admissions/officer" className="erp-btn erp-btn-primary">Open Admissions Review Queue</Link>
        )}
        <SignOutButton />
      </div>
    </section>
  );
}
