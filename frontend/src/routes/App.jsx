import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore } from '../store/authStore.js';
import { AppShell } from '../components/layout/AppShell.jsx';
import { LoginPage } from '../pages/LoginPage.jsx';
import { DashboardPage } from '../pages/DashboardPage.jsx';
import { LedgerPage } from '../pages/LedgerPage.jsx';
import { AnalyticsPage } from '../pages/AnalyticsPage.jsx';
import { NotFoundPage } from '../pages/NotFoundPage.jsx';

function ProtectedRoute() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return isAuthenticated ? <AppShell /> : <Navigate to="/login" replace />;
}

export default function App() {
  return <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route element={<ProtectedRoute />}>
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/ledger" element={<LedgerPage />} />
      <Route path="/analytics" element={<AnalyticsPage />} />
    </Route>
    <Route path="*" element={<NotFoundPage />} />
  </Routes>;
}
