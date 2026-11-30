import { Routes, Route, Link } from 'react-router-dom';
import { MainLayout } from '../layouts/MainLayout.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';
import { AuthUnavailable, ClerkAuthPage, PortalIdentity } from '../features/auth/AuthPages.jsx';
import {
  OfficerDashboardPage,
  OfficerReviewPage,
  StudentAdmissionsDashboard,
  StudentApplicationPage,
} from '../features/admissions/index.js';

export function AppRoutes({ clerkConfigured }) {
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route path="/" element={<div className="erp-card">CampusSync ERP <Link to="/portal">Open portal</Link></div>} />
        <Route path="/unauthorized" element={<AuthUnavailable />} />
        <Route path="/sign-in/*" element={clerkConfigured ? <ClerkAuthPage /> : <AuthUnavailable />} />
        <Route path="/sign-up/*" element={clerkConfigured ? <ClerkAuthPage register /> : <AuthUnavailable />} />
        <Route
          path="/portal"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured}>
              <PortalIdentity />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admissions"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured}>
              <StudentAdmissionsDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admissions/:id"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured}>
              <StudentApplicationPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admissions/officer"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured}>
              <OfficerDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admissions/officer/:id"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured}>
              <OfficerReviewPage />
            </ProtectedRoute>
          }
        />
      </Route>
    </Routes>
  );
}
