import { Routes, Route } from 'react-router-dom';
import { MainLayout } from '../layouts/MainLayout.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';

export function AppRoutes({ clerkConfigured }) {
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route path="/" element={<div>CampusSync ERP Skeleton</div>} />
        <Route path="/unauthorized" element={<div>Authentication required</div>} />
        <Route
          path="/portal"
          element={
            <ProtectedRoute clerkConfigured={clerkConfigured} isSignedIn={false}>
              <div>Portal Placeholder</div>
            </ProtectedRoute>
          }
        />
      </Route>
    </Routes>
  );
}
