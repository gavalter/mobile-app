import { useState, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  Terminal,
  Users,
  Package,
  Send,
  ShoppingBag,
  BarChart3,
  Shield,
  ShieldCheck,
  LogOut,
  Wifi,
  WifiOff,
  RefreshCw,
  Briefcase,
  Cloud,
  Menu,
  X,
  MessageSquare,
} from 'lucide-react';
import type { AppPage, AuthUser } from '../types';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus } from '../hooks/usePWAInstall';

interface NavItem {
  id: AppPage;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'intelligence', label: 'Intelligence', icon: Terminal },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'leads', label: 'Leads', icon: Users },
  { id: 'operations', label: 'Operations', icon: Briefcase },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'outreach', label: 'Outreach', icon: Send },
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'integrations', label: 'Integrations', icon: Cloud },
  { id: 'roles', label: 'Roles', icon: Shield },
];

const MOBILE_PRIMARY_IDS = new Set<AppPage>(['overview', 'intelligence', 'leads', 'orders']);

interface AppShellProps {
  user: AuthUser;
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onLogout: () => void;
  onOpenAssistant: () => void;
  pendingApprovalsCount?: number;
  syncStatus?: 'online' | 'offline' | 'syncing';
  pendingQueueCount?: number;
  primaryAction?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  user,
  activePage,
  onNavigate,
  onLogout,
  onOpenAssistant,
  pendingApprovalsCount = 0,
  syncStatus,
  pendingQueueCount = 0,
  primaryAction,
  children,
}: AppShellProps) {
  const isOnline = useOnlineStatus();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((i) => i.id === activePage) || NAV_ITEMS[0]!;

  const handleNavClick = (page: AppPage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#0A0D12] text-[#F3EDE0] flex flex-col md:flex-row">
      {/* Desktop Slim Near-Black Rail */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex md:w-[76px] md:shrink-0 md:flex-col md:items-center md:justify-between border-r border-[#1A2232] bg-[#07090E] py-5 sticky top-0 h-screen z-30"
      >
        <div className="flex flex-col items-center gap-6">
          <button
            type="button"
            onClick={() => handleNavClick('overview')}
            className="rounded-2xl transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-[#2E8BFF]"
            title="Gavalter AI"
            aria-label="Go to Overview"
          >
            <BrandMark className="h-11 w-11" />
          </button>

          <nav className="flex flex-col items-center gap-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              const showBadge = item.id === 'approvals' && pendingApprovalsCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  title={showBadge ? `${item.label} (${pendingApprovalsCount} pending)` : item.label}
                  aria-label={showBadge ? `${item.label} (${pendingApprovalsCount} pending)` : item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`group relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-[#2E8BFF] ${
                    active
                      ? 'bg-[#2E8BFF] text-[#07101E]'
                      : 'text-[#A8B3C5] hover:bg-[#111620] hover:text-[#F3EDE0]'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {showBadge && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#B88B58] px-1 font-mono text-[10px] font-bold leading-none text-[#07090E] tabular-nums">
                      {pendingApprovalsCount > 99 ? '99+' : pendingApprovalsCount}
                    </span>
                  )}
                  <span className="pointer-events-none absolute left-[60px] z-50 whitespace-nowrap rounded-lg border border-[#1E283A] bg-[#111620] px-2.5 py-1.5 text-xs font-medium text-[#F3EDE0] opacity-0 shadow-xl transition-opacity group-hover:opacity-100">
                    {item.label}
                    {showBadge ? ` · ${pendingApprovalsCount}` : ''}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col items-center gap-3">
          <PWAInstallButton compact />
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#1E283A] bg-[#111620] text-xs font-bold text-[#F3EDE0]"
            title={`${user.name} (${user.role})`}
          >
            {user.name
              .split(' ')
              .map((p) => p[0])
              .join('')
              .slice(0, 2)
              .toUpperCase()}
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#9AA5B8] transition-colors hover:bg-[#111620] hover:text-[#F3EDE0] focus-visible:outline-2 focus-visible:outline-[#2E8BFF]"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Minimal Industrial Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-[#1A2232]/80 bg-[#0A0D12]/90 px-4 py-3 backdrop-blur-md sm:px-8 sm:py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="md:hidden shrink-0">
              <BrandMark className="h-9 w-9" />
            </div>
            <div className="flex items-baseline gap-2.5 min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#F3EDE0] truncate">
                {currentNav.label}
              </h1>
              <span className="hidden sm:inline font-mono text-[11px] text-[#6D7A90] shrink-0">
                GAVALTER OS
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleNavClick('integrations')}
              title="Connectivity & offline sync status"
              className={`hidden sm:inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-[10px] font-mono font-semibold uppercase tracking-wider transition-colors ${
                (syncStatus || (isOnline ? 'online' : 'offline')) === 'offline'
                  ? 'border-[#B88B58]/50 bg-[#1B1712] text-[#E7C9A4]'
                  : (syncStatus === 'syncing')
                    ? 'border-[#2E8BFF]/50 bg-[#0F1B2B] text-[#BFDBFE]'
                    : 'border-[#1E283A] bg-[#111620] text-[#9AA5B8] hover:text-[#F3EDE0]'
              }`}
            >
              {syncStatus === 'syncing' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#2E8BFF]" />
              ) : (syncStatus || (isOnline ? 'online' : 'offline')) === 'offline' ? (
                <WifiOff className="h-3.5 w-3.5 text-[#B88B58]" />
              ) : (
                <Wifi className="h-3.5 w-3.5 text-[#2E8BFF]" />
              )}
              <span>
                {syncStatus === 'syncing'
                  ? 'SYNCING'
                  : (syncStatus || (isOnline ? 'online' : 'offline')) === 'offline'
                    ? 'OFFLINE'
                    : 'ONLINE'}
                {pendingQueueCount > 0 ? ` · ${pendingQueueCount}` : ''}
              </span>
            </button>
            <div className="hidden lg:block">
              <PWAInstallButton />
            </div>
            <button
              type="button"
              onClick={onOpenAssistant}
              className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-[#233046] bg-[#111620] px-3.5 py-2 text-xs font-semibold text-[#F3EDE0] transition-colors hover:border-[#2E8BFF]/60 hover:text-[#2E8BFF]"
            >
              <MessageSquare className="h-4 w-4 text-[#2E8BFF]" />
              <span>Ask AI</span>
            </button>
            {primaryAction}
          </div>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 pb-24 pt-5 sm:px-8 md:pb-10">
          <AnimatePresence mode="wait">
            <motion.div
              key={activePage}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Offline Banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-20 left-4 z-40 inline-flex items-center gap-2 rounded-xl border border-[#233046] bg-[#111620] px-3.5 py-2 text-xs font-medium text-[#F3EDE0] shadow-lg md:bottom-5 md:left-24"
        >
          <WifiOff className="h-4 w-4 text-[#B88B58]" />
          <span>Offline mode — showing cached view</span>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 items-center border-t border-[#1E283A] bg-[#07090E] px-2 pt-1.5 pb-safe md:hidden"
      >
        {[
          { id: 'overview' as AppPage, label: 'Overview', icon: LayoutDashboard },
          { id: 'intelligence' as AppPage, label: 'Intel', icon: Terminal },
          { id: 'leads' as AppPage, label: 'Leads', icon: Users },
          { id: 'orders' as AppPage, label: 'Orders', icon: ShoppingBag },
        ].map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium transition-colors ${
                active ? 'text-[#2E8BFF]' : 'text-[#9AA5B8] hover:text-[#F3EDE0]'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium text-[#9AA5B8] hover:text-[#F3EDE0]"
          aria-label="More pages and account"
        >
          <Menu className="h-5 w-5" />
          {pendingApprovalsCount > 0 && (
            <span className="absolute right-3 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#B88B58] px-1 font-mono text-[9px] font-bold leading-none text-[#07090E] tabular-nums">
              {pendingApprovalsCount > 9 ? '9+' : pendingApprovalsCount}
            </span>
          )}
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Bottom Sheet */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end bg-[#04060A]/75 backdrop-blur-xs md:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full rounded-t-3xl border-t border-[#1E283A] bg-[#111620] p-5 pb-safe text-[#F3EDE0] shadow-2xl"
            >
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#233046]" />
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#1E283A]">
                <div>
                  <div className="font-display text-sm font-bold">{user.name}</div>
                  <div className="text-xs text-[#9AA5B8]">
                    {user.email} ·{' '}
                    {user.role === 'super_admin'
                      ? 'Super Admin'
                      : user.role === 'admin'
                        ? 'Admin'
                        : 'Sales'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
                  aria-label="Close menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-1">
                {NAV_ITEMS.filter((i) => !MOBILE_PRIMARY_IDS.has(i.id)).map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  const showBadge = item.id === 'approvals' && pendingApprovalsCount > 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      className={`flex min-h-[48px] items-center justify-between rounded-xl px-3 text-sm font-medium ${
                        active ? 'bg-[#161D2B] text-[#2E8BFF]' : 'text-[#F3EDE0] hover:bg-[#161D2B]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4 text-[#2E8BFF]" />
                        <span>{item.label}</span>
                      </span>
                      {showBadge && (
                        <span className="rounded-full bg-[#B88B58] px-2 py-0.5 font-mono text-[11px] font-bold text-[#07090E] tabular-nums">
                          {pendingApprovalsCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-col gap-2 pt-3 border-t border-[#1E283A]">
                <PWAInstallButton />
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout();
                  }}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#233046] bg-[#161D2B] text-sm font-semibold text-[#F3EDE0] hover:border-[#B88B58]/50"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign out</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
