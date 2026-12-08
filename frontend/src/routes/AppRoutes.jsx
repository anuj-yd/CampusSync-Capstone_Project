import { Routes, Route } from 'react-router-dom';
import { MainLayout } from '../layouts/MainLayout.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';
import { StudentResultsPage } from '../features/exams/StudentResultsPage.jsx';
import { StudentReportCardPage } from '../features/exams/StudentReportCardPage.jsx';

export function AppRoutes({ clerkConfigured }) {
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route path="/" element={<div>CampusSync ERP Skeleton</div>} />
        <Route path="/unauthorized" element={<div>Authentication required</div>} />
        <Route
          path="/portal"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured}>
              <div>Portal Placeholder</div>
            </ProtectedRoute>
          }
        />
        <Route
          path="/portal/exams"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured}>
              <StudentResultsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/portal/exams/results/:resultId"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured}>
              <StudentReportCardPage />
            </ProtectedRoute>
          }
        />
      </Route>
    </Routes>
  );
}
