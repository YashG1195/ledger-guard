import { Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';
import { Login } from '../pages/Login.jsx';
import { DashboardPage } from '../pages/DashboardPage.jsx';
import { LedgerPage } from '../pages/LedgerPage.jsx';
import { AnalyticsPage } from '../pages/AnalyticsPage.jsx';
import { NotFoundPage } from '../pages/NotFoundPage.jsx';
import { SettingsPage } from '../pages/SettingsPage.jsx';
import { ErrorBoundary } from './ErrorBoundary.jsx';

export default function App() {
  return <ErrorBoundary><Routes>
    <Route path="/login" element={<Login />} />
    <Route element={<ProtectedRoute />}>
      <Route element={<AppShell />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/ledger" element={<LedgerPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
    </Route>
    <Route path="*" element={<NotFoundPage />} />
  </Routes></ErrorBoundary>;
}
