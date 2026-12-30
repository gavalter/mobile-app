import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, setAuthToken } from './lib/api';
import type { AppPage, AuthUser, Lead, OverviewSummary } from './types';
import { LoginView } from './components/LoginView';
import { AppShell } from './components/AppShell';
import { OverviewPage } from './components/OverviewPage';
import { IntelligencePage } from './components/IntelligencePage';
import { ApprovalsPage } from './components/ApprovalsPage';
import { LeadsPage } from './components/LeadsPage';
import { ProductsPage } from './components/ProductsPage';
import { OutreachPage } from './components/OutreachPage';
import { OrdersPage } from './components/OrdersPage';
import { AnalyticsPage } from './components/AnalyticsPage';
import { RolesPage } from './components/RolesPage';
import { OperationsPage } from './components/OperationsPage';
import { IntegrationsPage } from './components/IntegrationsPage';
import { LeadFormModal } from './components/LeadFormModal';
import { CsvImportModal } from './components/CsvImportModal';
import { LeadDetailDrawer } from './components/LeadDetailDrawer';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
import { BrandMark } from './components/BrandMark';
import {
  cacheRecords,
  clearAllOfflineData,
  flushSyncQueue,
  getCachedRecords,
  getSyncQueue,
} from './lib/offlineStore';

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [adminEmailHint, setAdminEmailHint] = useState<string | undefined>(undefined);
  const [authStatusError, setAuthStatusError] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activePage, setActivePage] = useState<AppPage>('overview');

  const [overview, setOverview] = useState<OverviewSummary | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState<'online' | 'offline' | 'syncing'>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online'
  );
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [leadFormOpen, setLeadFormOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [quoteLeadId, setQuoteLeadId] = useState<string | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);

  const refreshQueueCount = useCallback(async () => {
    const items = await getSyncQueue();
    setPendingQueueCount(items.length);
  }, []);

  const refreshApprovalsCount = useCallback(async () => {
    try {
      const res = await api.getApprovals();
      setPendingApprovalsCount(res.approvals.filter((a) => a.status === 'pending').length);
    } catch {
      // Keep previous count if unreachable
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('offline');
      const [ovCache, leadsCache] = await Promise.all([
        getCachedRecords<OverviewSummary>('overview'),
        getCachedRecords<Lead[]>('leads'),
      ]);
      if (ovCache?.data) setOverview(ovCache.data);
      if (leadsCache?.data) setLeads(leadsCache.data);
      await refreshQueueCount();
      setLoadingData(false);
      return;
    }
    try {
      setSyncStatus('syncing');
      const [ov, leadsRes, approvalsRes] = await Promise.all([
        api.getOverview(),
        api.getLeads(),
        api.getApprovals().catch(() => ({ approvals: [] })),
      ]);
      setOverview(ov);
      setLeads(leadsRes.leads);
      setPendingApprovalsCount(
        approvalsRes.approvals.filter((a) => a.status === 'pending').length
      );
      await Promise.all([
        cacheRecords('overview', ov),
        cacheRecords('leads', leadsRes.leads),
        cacheRecords('products', ov.products),
      ]);
      setSyncStatus('online');
      await refreshQueueCount();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load workspace data.';
      if (msg.toLowerCase().includes('authentication') || msg.toLowerCase().includes('expired')) {
        setAuthToken(null);
        setUser(null);
      } else {
        setDataError(msg);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setSyncStatus('offline');
        } else {
          setSyncStatus('online');
        }
      }
    } finally {
      setLoadingData(false);
    }
  }, [refreshQueueCount]);

  const replayOfflineQueue = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    setSyncStatus('syncing');
    await flushSyncQueue(async (item) => {
      try {
        await api.rawRequest(item.path, item.method, item.body);
        return { ok: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sync failed';
        const conflict = message.includes('409') || message.toLowerCase().includes('conflict');
        return { ok: false, conflict, error: message };
      }
    });
    await refreshQueueCount();
    setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online');
  }, [refreshQueueCount]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const status = await api.authStatus();
        if (!active) return;
        setNeedsSetup(status.needsSetup);
        setAdminEmailHint(status.adminEmailHint);
        setAuthStatusError(null);
        if (!status.needsSetup) {
          try {
            const me = await api.me();
            if (active && me.user) setUser(me.user);
          } catch {
            // No valid session cookie — stay on login view
          }
        }
      } catch (err) {
        if (!active) return;
        setAuthStatusError(err instanceof Error ? err.message : 'Unable to reach workspace server.');
      } finally {
        if (active) setAuthChecking(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (user) {
      void refreshWorkspace();
    }
  }, [user, refreshWorkspace]);

  useEffect(() => {
    const onOnline = () => {
      setSyncStatus('online');
      if (user) {
        void replayOfflineQueue().then(() => refreshWorkspace());
      }
    };
    const onOffline = () => setSyncStatus('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [user, replayOfflineQueue, refreshWorkspace]);

  const handleAuthenticated = (authenticatedUser: AuthUser) => {
    setNeedsSetup(false);
    setUser(authenticatedUser);
    setActivePage('overview');
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session regardless
    }
    setAuthToken(null);
    await clearAllOfflineData();
    setPendingQueueCount(0);
    setUser(null);
    setOverview(null);
    setLeads([]);
    setPendingApprovalsCount(0);
    setSelectedLeadId(null);
    setAssistantOpen(false);
    setActivePage('overview');
    try {
      const status = await api.authStatus();
      setNeedsSetup(status.needsSetup);
    } catch {
      // Ignore
    }
  };

  const openAddLead = () => {
    setEditingLead(null);
    setLeadFormOpen(true);
  };

  const openEditLead = (lead: Lead) => {
    setEditingLead(lead);
    setLeadFormOpen(true);
  };

  const selectedLead = selectedLeadId ? leads.find((l) => l.id === selectedLeadId) ?? null : null;

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#0A0D12] flex flex-col items-center justify-center gap-4">
        <BrandMark className="h-12 w-12" />
        <p className="text-sm font-medium text-[#9AA5B8]">Loading Gavalter AI...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        needsSetup={needsSetup}
        adminEmailHint={adminEmailHint}
        startupError={authStatusError}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const headerPrimaryAction =
    activePage === 'overview' || activePage === 'leads' ? (
      <button
        type="button"
        onClick={openAddLead}
        className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF]"
      >
        <Plus className="h-4 w-4" />
        <span>Add lead</span>
      </button>
    ) : undefined;

  return (
    <AppShell
      user={user}
      activePage={activePage}
      onNavigate={setActivePage}
      onLogout={() => void handleLogout()}
      onOpenAssistant={() => setAssistantOpen(true)}
      pendingApprovalsCount={pendingApprovalsCount}
      syncStatus={syncStatus}
      pendingQueueCount={pendingQueueCount}
      primaryAction={headerPrimaryAction}
    >
      {activePage === 'overview' ? (
        <OverviewPage
          user={user}
          overview={overview}
          loading={loadingData}
          error={dataError}
          onRefresh={refreshWorkspace}
          onOpenLeads={(openLeadId) => {
            setActivePage('leads');
            if (openLeadId) setSelectedLeadId(openLeadId);
          }}
          onOpenAddLead={openAddLead}
          onOpenImportCsv={() => setCsvModalOpen(true)}
        />
      ) : activePage === 'intelligence' ? (
        <IntelligencePage
          leads={leads}
          onOpenAssistant={() => setAssistantOpen(true)}
          onGoToLeads={() => setActivePage('leads')}
        />
      ) : activePage === 'approvals' ? (
        <ApprovalsPage user={user} onChanged={refreshWorkspace} />
      ) : activePage === 'leads' ? (
        <LeadsPage
          leads={leads}
          loading={loadingData}
          error={dataError}
          selectedLeadId={selectedLeadId}
          onSelectLead={setSelectedLeadId}
          onOpenAddLead={openAddLead}
          onOpenImportCsv={() => setCsvModalOpen(true)}
          onRefresh={refreshWorkspace}
        />
      ) : activePage === 'products' ? (
        <ProductsPage
          user={user}
          onRefreshOverview={refreshWorkspace}
          onApprovalQueued={() => void refreshApprovalsCount()}
        />
      ) : activePage === 'outreach' ? (
        <OutreachPage
          leads={leads}
          onOpenLead={(leadId) => {
            setActivePage('leads');
            setSelectedLeadId(leadId);
          }}
          onApprovalQueued={() => void refreshApprovalsCount()}
        />
      ) : activePage === 'orders' ? (
        <OrdersPage
          user={user}
          leads={leads}
          onRefreshOverview={refreshWorkspace}
          onApprovalQueued={() => void refreshApprovalsCount()}
          preselectedLeadId={quoteLeadId}
          onClearPreselectedLead={() => setQuoteLeadId(null)}
        />
      ) : activePage === 'operations' ? (
        <OperationsPage
          user={user}
          leads={leads}
          onRefreshWorkspace={refreshWorkspace}
        />
      ) : activePage === 'integrations' ? (
        <IntegrationsPage
          user={user}
          onRetryQueue={replayOfflineQueue}
          onQueueChanged={refreshQueueCount}
        />
      ) : activePage === 'analytics' ? (
        <AnalyticsPage />
      ) : (
        <RolesPage user={user} />
      )}

      <LeadFormModal
        open={leadFormOpen}
        editingLead={editingLead}
        onClose={() => {
          setLeadFormOpen(false);
          setEditingLead(null);
        }}
        onSaved={async () => {
          await refreshWorkspace();
        }}
      />

      <CsvImportModal
        open={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        onImported={async () => {
          await refreshWorkspace();
          setActivePage('leads');
        }}
      />

      <LeadDetailDrawer
        lead={selectedLead}
        user={user}
        onClose={() => setSelectedLeadId(null)}
        onEdit={(lead) => openEditLead(lead)}
        onChanged={refreshWorkspace}
        onApprovalQueued={() => void refreshApprovalsCount()}
        onCreateQuoteForLead={(id) => {
          setSelectedLeadId(null);
          setQuoteLeadId(id);
          setActivePage('orders');
        }}
      />

      <AiAssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        user={user}
        contextPage={activePage}
      />
    </AppShell>
  );
}
