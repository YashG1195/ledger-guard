import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Building2,
  Clock3,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Settings,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.js';
import { useLedgerStore } from '../../store/ledgerStore.js';
import { useAnalyticsStore } from '../../store/analyticsStore.js';
import { connectSocket } from '../../services/socket.js';
import { ToastContainer } from './ToastContainer.jsx';

const links = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/ledger', label: 'Ledger', icon: ArrowLeftRight },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function SidebarContents({ collapsed = false, onNavigate, onLogout }) {
  return (
    <>
      <div className={`flex h-[76px] shrink-0 items-center gap-3 px-5 ${collapsed ? 'md:justify-center md:px-2' : ''}`}>
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-600 text-white">
          <ShieldCheck size={21} aria-hidden="true" />
        </div>
        <div className={collapsed ? 'md:hidden' : ''}>
          <p className="font-bold tracking-tight text-ink">LedgerGuard</p>
          <p className="text-xs text-muted">Billing workspace</p>
        </div>
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-1 px-3 py-3">
        {links.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end
            title={collapsed ? label : undefined}
            onClick={onNavigate}
            className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${collapsed ? 'md:justify-center md:px-0' : ''} ${isActive ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-canvas hover:text-ink'}`}
          >
            <Icon size={19} className="shrink-0" aria-hidden="true" />
            <span className={collapsed ? 'md:hidden' : ''}>{label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          title={collapsed ? 'Logout' : undefined}
          aria-label={collapsed ? 'Logout' : undefined}
          onClick={onLogout}
          className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-muted transition hover:bg-status-failed/5 hover:text-status-failed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${collapsed ? 'md:justify-center md:px-0' : ''}`}
        >
          <LogOut size={19} className="shrink-0" aria-hidden="true" />
          <span className={collapsed ? 'md:hidden' : ''}>Logout</span>
        </button>
      </nav>

      <div className={`border-t border-line px-4 py-4 ${collapsed ? 'md:px-2' : ''}`}>
        <p className={`text-xs leading-5 text-muted ${collapsed ? 'md:hidden' : ''}`}>Private workspace for your organization</p>
      </div>
    </>
  );
}

export function AppShell() {
  const { user, token, logout, tenantName, displayExpiresAt: expiresAt } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [remainingMs, setRemainingMs] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const expirationHandled = useRef(false);

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileDrawerOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileDrawerOpen]);

  useEffect(() => {
    if (!expiresAt) {
      setRemainingMs(null);
      return undefined;
    }

    expirationHandled.current = false;
    const updateCountdown = () => {
      const remaining = Math.max(0, expiresAt - Date.now());
      setRemainingMs(remaining);
      if (remaining === 0 && !expirationHandled.current) {
        expirationHandled.current = true;
        logout();
        navigate('/login?expired=1', { replace: true });
      }
    };

    updateCountdown();
    const intervalId = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(intervalId);
  }, [expiresAt, logout, navigate]);

  useEffect(() => {
    const socket = connectSocket(token);
    let handledTokenError = false;
    const onConnect = () => {
      const ledger = useLedgerStore.getState();
      ledger.fetchTransactions(ledger.page);
      useAnalyticsStore.getState().fetchAll();
    };
    const onTransaction = ({ transactionId, status } = {}) => {
      const ledger = useLedgerStore.getState();
      if (!ledger.updateTransactionStatus(transactionId, status)) {
        ledger.fetchTransactions(ledger.page);
      }
    };
    const onUsage = () => useAnalyticsStore.getState().scheduleRefresh();
    const onConnectError = (error) => {
      if (handledTokenError || !error.message?.toLowerCase().includes('token')) return;
      handledTokenError = true;
      logout();
      navigate('/login?expired=1', { replace: true });
    };
    socket.on('connect', onConnect);
    socket.on('transaction:update', onTransaction);
    socket.on('usage:update', onUsage);
    socket.on('connect_error', onConnectError);
    return () => {
      socket.off('connect', onConnect);
      socket.off('transaction:update', onTransaction);
      socket.off('usage:update', onUsage);
      socket.off('connect_error', onConnectError);
    };
  }, [token, logout, navigate]);

  const signOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const remainingSeconds = Math.ceil((remainingMs || 0) / 1000);
  const countdown = `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`;
  const sessionWarning = remainingMs !== null && remainingMs <= 120_000;
  const pageTitle = location.pathname === '/ledger'
    ? 'Ledger'
    : location.pathname === '/analytics'
      ? 'Analytics'
      : location.pathname === '/settings'
        ? 'Settings'
      : 'Dashboard';

  return (
    <div className="min-h-screen bg-canvas md:flex">
      <aside className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-white transition-[width] duration-200 md:flex ${sidebarCollapsed ? 'w-[5.5rem]' : 'w-64'}`}>
        <SidebarContents collapsed={sidebarCollapsed} onLogout={signOut} />
        <button
          type="button"
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!sidebarCollapsed}
          className="absolute -right-3 top-[86px] grid size-7 place-items-center rounded-full border border-line bg-white text-muted shadow-sm transition hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          {sidebarCollapsed ? <PanelLeftOpen size={15} aria-hidden="true" /> : <PanelLeftClose size={15} aria-hidden="true" />}
        </button>
      </aside>

      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="presentation">
          <button
            type="button"
            aria-label="Close navigation drawer"
            className="absolute inset-0 size-full bg-ink/40"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-2xl"
          >
            <button
              type="button"
              aria-label="Close navigation drawer"
              onClick={() => setMobileDrawerOpen(false)}
              className="absolute right-4 top-5 z-10 grid size-9 place-items-center rounded-lg text-muted hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <X size={19} aria-hidden="true" />
            </button>
            <SidebarContents onNavigate={() => setMobileDrawerOpen(false)} onLogout={signOut} />
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1">
        <header className="flex min-h-[76px] flex-wrap items-center justify-between gap-3 border-b border-line bg-white/90 px-4 py-3 backdrop-blur sm:px-6 md:px-9">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation drawer"
              aria-expanded={mobileDrawerOpen}
              onClick={() => setMobileDrawerOpen(true)}
              className="grid size-10 shrink-0 place-items-center rounded-xl border border-line text-muted hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 md:hidden"
            >
              <Menu size={19} aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted">Workspace</p>
              <h1 className="truncate text-lg font-bold sm:text-xl">{pageTitle}</h1>
            </div>
          </div>

          <div className="flex min-w-0 items-center justify-end gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-2 rounded-xl px-2 py-1.5 sm:px-3">
              <Building2 size={17} className="shrink-0 text-brand-600" aria-hidden="true" />
              <div className="min-w-0">
                <p className="max-w-28 truncate text-sm font-semibold text-ink sm:max-w-52" title={tenantName}>{tenantName}</p>
                <p className="max-w-32 truncate text-xs text-muted sm:max-w-52" title={user?.email}>{user?.email || 'Account session'}</p>
              </div>
            </div>
            {remainingMs !== null && (
              <div
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-2 text-xs font-medium sm:px-2.5 ${sessionWarning ? 'border-status-pending/20 bg-status-pending/10 text-status-pending' : 'border-line text-muted'}`}
                title={`Session expiry: ${new Date(expiresAt).toLocaleString()}`}
                aria-live={sessionWarning ? 'polite' : 'off'}
              >
                <Clock3 size={14} />
                <span>{sessionWarning ? 'Expires soon' : countdown}</span>
              </div>
            )}
            <div className="hidden items-center gap-1.5 rounded-full border border-line px-2.5 py-2 text-xs font-medium text-muted lg:flex">
              <Activity size={14} className="text-status-success" aria-hidden="true" /> Tenant isolated
            </div>
            <button
              type="button"
              onClick={signOut}
              className="grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-canvas hover:text-status-failed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 md:hidden"
              aria-label="Logout"
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="mx-auto w-full max-w-7xl p-4 sm:p-6 md:p-9">
          <Outlet />
        </div>
      </main>
      <ToastContainer />
    </div>
  );
}
