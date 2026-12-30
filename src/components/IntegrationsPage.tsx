import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  FileSpreadsheet,
  ShieldCheck,
  Smartphone,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Trash2,
  ExternalLink,
  Wifi,
  WifiOff,
  Lock,
  Download,
} from 'lucide-react';
import { api, type SecurityPolicy } from '../lib/api';
import { getApiBaseUrl, setApiBaseUrl } from '../lib/apiConfig';
import {
  getGoogleAccessToken,
  getGoogleAuthSnapshot,
  googleSignInForSheets,
  googleSignOut,
  subscribeGoogleAuth,
  type GoogleAuthSnapshot,
} from '../lib/googleAuth';
import {
  clearAllOfflineData,
  getSyncQueue,
  removeQueueItem,
  type OfflineMutation,
} from '../lib/offlineStore';
import { formatRelativeTime } from '../lib/format';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { AuthUser, GoogleSheetsConfig, GoogleSheetsTabName, MfaStatus } from '../types';

type IntTab = 'sheets' | 'security' | 'offline';

const INPUT =
  'mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none';

function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match?.[1] || trimmed;
}

const PERMISSION_MATRIX = [
  { capability: 'View leads, CRM & customers', superAdmin: true, admin: true, staff: true },
  { capability: 'Queue AI messages & draft quotes', superAdmin: true, admin: true, staff: true },
  { capability: 'Edit product prices & supplier records', superAdmin: true, admin: true, staff: false },
  { capability: 'Approve payments, quotes & external sends', superAdmin: true, admin: true, staff: false },
  { capability: 'View expenses, P&L & audit logs', superAdmin: true, admin: true, staff: false },
  { capability: 'Configure Google Sheets auto-sync', superAdmin: true, admin: true, staff: false },
  { capability: 'Manage Super Admin accounts & MFA policy', superAdmin: true, admin: false, staff: false },
];

interface IntegrationsPageProps {
  user: AuthUser;
  onRetryQueue: () => Promise<void>;
  onQueueChanged: () => Promise<void>;
}

export function IntegrationsPage({ user, onRetryQueue, onQueueChanged }: IntegrationsPageProps) {
  const isAdmin = user.role === 'admin' || user.role === 'super_admin';
  const isSuperAdmin = user.role === 'super_admin';
  const isOnline = useOnlineStatus();

  const [tab, setTab] = useState<IntTab>(isAdmin ? 'sheets' : 'security');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Google Sheets state
  const [googleAuth, setGoogleAuth] = useState<GoogleAuthSnapshot>(() => getGoogleAuthSnapshot());
  const [sheetsConfig, setSheetsConfig] = useState<GoogleSheetsConfig | null>(null);
  const [sheetTabs, setSheetTabs] = useState<GoogleSheetsTabName[]>([]);
  const [sheetInput, setSheetInput] = useState('');
  const [confirmSyncOpen, setConfirmSyncOpen] = useState(false);

  // MFA & Security state
  const [mfa, setMfa] = useState<(MfaStatus & { localAccount?: boolean }) | null>(null);
  const [policy, setPolicy] = useState<SecurityPolicy | null>(null);
  const [enrollData, setEnrollData] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Offline queue & Android backend config state
  const [queue, setQueue] = useState<OfflineMutation[]>([]);
  const [apiBaseInput, setApiBaseInput] = useState(() => getApiBaseUrl());

  const loadSheets = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await api.getSheetsStatus();
      setSheetsConfig(res.config);
      setSheetTabs(res.tabs);
      setSheetInput(res.config.spreadsheetId || '');
    } catch {
      // Ignore if offline
    }
  }, [isAdmin]);

  const loadSecurity = useCallback(async () => {
    try {
      const [mRes, pRes] = await Promise.all([api.mfaStatus(), api.getSecurityPolicy()]);
      setMfa(mRes);
      setPolicy(pRes.policy);
    } catch {
      // Ignore if offline
    }
  }, []);

  const loadQueue = useCallback(async () => {
    const items = await getSyncQueue();
    setQueue(items);
  }, []);

  useEffect(() => {
    const unsub = subscribeGoogleAuth(setGoogleAuth);
    void loadSheets();
    void loadSecurity();
    void loadQueue();
    return unsub;
  }, [loadSheets, loadSecurity, loadQueue]);

  // --- Google Sheets handlers ---
  const handleGoogleConnect = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const snap = await googleSignInForSheets();
      setGoogleAuth(snap);
      setNotice(`Connected Google account ${snap.email || ''} for Sheets API access (in-memory session).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in cancelled or failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleDisconnect = async () => {
    await googleSignOut();
    setGoogleAuth({ connected: false, email: null, hasToken: false });
    setNotice('Disconnected Google Sheets access token from memory.');
  };

  const handleSaveSheetId = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const id = extractSpreadsheetId(sheetInput);
      const res = await api.updateSheetsConfig({ spreadsheetId: id });
      setSheetsConfig(res.config);
      setSheetInput(res.config.spreadsheetId);
      setNotice(id ? 'Spreadsheet ID saved. Run a real read/write test to verify access.' : 'Spreadsheet ID cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Spreadsheet ID.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAutoSync = async () => {
    if (!sheetsConfig) return;
    setError(null);
    try {
      const res = await api.updateSheetsConfig({ autoSyncEnabled: !sheetsConfig.autoSyncEnabled });
      setSheetsConfig(res.config);
      setNotice(`Auto-sync ${res.config.autoSyncEnabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update auto-sync setting.');
    }
  };

  const handleCreateSpreadsheet = async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setError('Click "Sign in with Google" first to authorize spreadsheet creation.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createSpreadsheet(token, 'GAVALTER AI Master Sync');
      setSheetsConfig(res.config);
      setSheetInput(res.config.spreadsheetId);
      setNotice(`Created "${res.config.spreadsheetTitle}" with all 11 tabs.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Google Sheet.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestSheets = async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setError('Click "Sign in with Google" first to test live read access.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.testSheetsConnection(token, extractSpreadsheetId(sheetInput) || undefined);
      setSheetsConfig(res.config);
      setNotice(`Connected & verified "${res.title}" (${res.tabsFound.length} tabs found, ${res.latencyMs}ms).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sheets test failed.');
      await loadSheets();
    } finally {
      setBusy(false);
    }
  };

  const executeConfirmedSync = async () => {
    setConfirmSyncOpen(false);
    const token = getGoogleAccessToken();
    if (!token) {
      setError('Click "Sign in with Google" first to sync records.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncToSheets(token, extractSpreadsheetId(sheetInput) || undefined);
      setSheetsConfig(res.config);
      setNotice(`Synced all 11 tabs successfully in ${res.durationMs}ms.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sheets sync failed.');
      await loadSheets();
    } finally {
      setBusy(false);
    }
  };

  // --- MFA handlers ---
  const handleStartEnroll = async () => {
    setError(null);
    setNotice(null);
    setRecoveryCodes(null);
    setBusy(true);
    try {
      const res = await api.mfaEnroll();
      setEnrollData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start MFA enrollment.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEnroll = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.mfaVerifyEnroll(verifyCode.trim());
      setRecoveryCodes(res.recoveryCodes);
      setEnrollData(null);
      setVerifyCode('');
      setNotice('Two-factor authentication is now enabled. Save your single-use recovery codes securely.');
      await loadSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableMfa = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.mfaDisable(disableCode.trim());
      setDisableCode('');
      setNotice('Two-factor authentication disabled.');
      await loadSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disable MFA.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMfaPolicy = async () => {
    if (!policy) return;
    setError(null);
    try {
      const res = await api.updateSecurityPolicy({
        requireMfaForSuperAdmin: !policy.requireMfaForSuperAdmin,
      });
      setPolicy(res.policy);
      setNotice(`Mandatory Super Admin MFA policy ${res.policy.requireMfaForSuperAdmin ? 'enabled' : 'disabled'}.`);
      await loadSecurity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update policy.');
    }
  };

  const handleClearCache = async () => {
    await clearAllOfflineData();
    await loadQueue();
    await onQueueChanged();
    setNotice('Cleared IndexedDB offline cache and pending sync queue on this device.');
  };

  const handleDiscardMutation = async (id: string) => {
    await removeQueueItem(id);
    await loadQueue();
    await onQueueChanged();
  };

  const handleSaveApiBase = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const saved = await setApiBaseUrl(apiBaseInput);
      setApiBaseInput(saved);
      setNotice(
        saved
          ? `Backend API URL saved (${saved}). Used for API calls from this device/APK.`
          : 'Backend API URL cleared — using same-origin web server.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid backend URL.');
    }
  };

  const handleExportBackup = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const data = await api.exportBackupJson();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gavalter-os-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice('Downloaded sanitized workspace backup JSON (password hashes and MFA secrets excluded).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setBusy(false);
    }
  };

  const copySecret = async () => {
    if (!enrollData) return;
    try {
      await navigator.clipboard.writeText(enrollData.secret);
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="bento-card p-6 space-y-1">
        <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
          Integrations, 2FA &amp; Offline Engine
        </p>
        <h2 className="font-display text-2xl font-bold text-[#F3EDE0]">
          Google Sheets sync, security &amp; Android PWA
        </h2>
        <p className="text-xs text-[#9AA5B8]">
          Connect Google Sheets via OAuth, enforce authenticator-app TOTP 2FA, and manage offline sync state on Android devices.
        </p>
      </div>

      <div className="flex items-center gap-6 overflow-x-auto border-b border-[#1E283A] px-1">
        {[
          ...(isAdmin ? [{ id: 'sheets' as IntTab, label: 'Google Sheets Sync', icon: FileSpreadsheet }] : []),
          { id: 'security' as IntTab, label: 'Security & 2FA', icon: ShieldCheck },
          { id: 'offline' as IntTab, label: `Offline & Android (${queue.length})`, icon: Smartphone },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-xs sm:text-sm font-semibold transition-colors ${
                active ? 'text-[#2E8BFF]' : 'text-[#9AA5B8] hover:text-[#F3EDE0]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
              {active && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#2E8BFF]" />}
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#2E8BFF]/40 bg-[#0F1B2B] px-4 py-3 text-xs text-[#BFDBFE]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2E8BFF]" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#B88B58]/50 bg-[#1B1712] px-4 py-3 text-xs text-[#E7C9A4]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#B88B58]" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'sheets' && isAdmin && (
        <div className="space-y-5">
          <div className="bento-card p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#1E283A] pb-5">
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[#F3EDE0]">Google Workspace Connection</h3>
                <p className="text-xs text-[#9AA5B8]">
                  Master database stays authoritative (one-way upsert sync into 11 tabs using stable record IDs).
                  Access tokens stay strictly in memory and are never saved to browser storage. Auto-sync runs only
                  during an active signed-in session; headless background sync is disabled by client-only OAuth policy.
                  Use Manual Sync Now anytime after connecting Google.
                </p>
              </div>
              {googleAuth.connected ? (
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-medium text-[#BFDBFE]">{googleAuth.email}</span>
                  <button
                    type="button"
                    onClick={() => void handleGoogleDisconnect()}
                    className="rounded-xl border border-[#233046] bg-[#161D2B] px-3.5 py-2 text-xs font-semibold text-[#F3EDE0] hover:border-[#B88B58]/60"
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGoogleConnect()}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2.5 rounded-full border border-[#747775] bg-white px-4 py-2 text-xs font-semibold text-[#1F1F1F] transition-colors hover:bg-[#F3F4F6] disabled:opacity-60"
                >
                  <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                  <span>Sign in with Google</span>
                </button>
              )}
            </div>

            <form onSubmit={handleSaveSheetId} className="space-y-3">
              <label className="block text-xs font-semibold text-[#C7D0DE]">
                Target Google Spreadsheet URL or ID
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  value={sheetInput}
                  onChange={(e) => setSheetInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="flex-1 rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm font-mono text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] rounded-xl border border-[#233046] bg-[#161D2B] px-4 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                >
                  Save ID
                </button>
              </div>
              {sheetsConfig?.spreadsheetUrl && (
                <a
                  href={sheetsConfig.spreadsheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-[#2E8BFF] hover:underline"
                >
                  <span>Open {sheetsConfig.spreadsheetTitle || 'linked spreadsheet'}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </form>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={busy || !googleAuth.connected}
                onClick={() => void handleCreateSpreadsheet()}
                className="min-h-[40px] rounded-xl border border-[#233046] bg-[#161D2B] px-4 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 disabled:opacity-40"
              >
                Create Master Sheet (11 tabs)
              </button>
              <button
                type="button"
                disabled={busy || !googleAuth.connected || !sheetsConfig?.spreadsheetId}
                onClick={() => void handleTestSheets()}
                className="min-h-[40px] rounded-xl border border-[#233046] bg-[#161D2B] px-4 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 disabled:opacity-40"
              >
                Run Read/Write Test
              </button>
              <button
                type="button"
                disabled={busy || !googleAuth.connected || !sheetsConfig?.spreadsheetId}
                onClick={() => setConfirmSyncOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>Sync Now</span>
              </button>
              {sheetsConfig && (
                <label className="ml-auto flex items-center gap-2 text-xs text-[#C7D0DE] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sheetsConfig.autoSyncEnabled}
                    onChange={() => void handleToggleAutoSync()}
                    className="h-4 w-4 accent-[#2E8BFF]"
                  />
                  <span>Auto-sync enabled</span>
                </label>
              )}
            </div>

            {sheetsConfig && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[#1E283A] pt-4 text-xs">
                <div>
                  <div className="text-[11px] text-[#6D7A90]">Connection test</div>
                  <div className={`font-semibold ${sheetsConfig.lastTestOk ? 'text-[#2E8BFF]' : 'text-[#B88B58]'}`}>
                    {sheetsConfig.lastTestOk ? 'Verified OK' : 'Not verified'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#6D7A90]">Last tested</div>
                  <div className="font-mono text-[#C7D0DE]">
                    {sheetsConfig.lastTestAt ? formatRelativeTime(sheetsConfig.lastTestAt) : 'Never'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#6D7A90]">Last synced</div>
                  <div className="font-mono text-[#C7D0DE]">
                    {sheetsConfig.lastSyncedAt ? formatRelativeTime(sheetsConfig.lastSyncedAt) : 'Never'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#6D7A90]">Last error</div>
                  <div className="truncate text-[#E7C9A4]">{sheetsConfig.lastError || 'None'}</div>
                </div>
              </div>
            )}
          </div>

          <div className="bento-card p-6 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#F3EDE0]">Mapped Spreadsheet Tabs ({sheetTabs.length})</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {sheetTabs.map((t) => (
                <div key={t} className="rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 py-2.5">
                  <div className="text-xs font-semibold text-[#F3EDE0] truncate">{t}</div>
                  <div className="font-mono text-[11px] text-[#6D7A90] tabular-nums">
                    {sheetsConfig?.tabCounts?.[t] !== undefined ? `${sheetsConfig.tabCounts[t]} rows` : 'Pending sync'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {sheetsConfig && sheetsConfig.history.length > 0 && (
            <div className="bento-card p-6 space-y-3">
              <h3 className="font-display text-sm font-bold text-[#F3EDE0]">Recent Sync History</h3>
              <ul className="divide-y divide-[#1E283A] text-xs">
                {sheetsConfig.history.slice(0, 10).map((entry) => (
                  <li key={entry.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className={`font-mono uppercase font-semibold ${entry.status === 'error' ? 'text-[#E7C9A4]' : 'text-[#2E8BFF]'}`}>
                        {entry.status}
                      </span>{' '}
                      <span className="text-[#C7D0DE]">by {entry.syncedBy}</span>
                      {entry.errorMessage && <span className="text-[#E7C9A4]"> — {entry.errorMessage}</span>}
                    </div>
                    <span className="font-mono text-[11px] text-[#6D7A90] tabular-nums">
                      {entry.durationMs}ms · {formatRelativeTime(entry.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === 'security' && (
        <div className="space-y-5">
          <div className="bento-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#F3EDE0]">Authenticator App 2FA (TOTP)</h3>
                <p className="text-xs text-[#9AA5B8]">
                  RFC 6238 time-based one-time passwords compatible with Google Authenticator, Authy, and 1Password.
                </p>
              </div>
              <span className={`font-mono text-xs font-bold uppercase ${mfa?.enabled ? 'text-[#2E8BFF]' : 'text-[#B88B58]'}`}>
                {mfa?.enabled ? '2FA Enabled' : '2FA Not Enabled'}
              </span>
            </div>

            {mfa && mfa.localAccount === false && (
              <div className="rounded-xl border border-[#B88B58]/40 bg-[#1B1712] p-3.5 text-xs text-[#E7C9A4]">
                This session uses an environment or external Supabase login rather than a stored workspace user record. Configure TOTP directly inside your Supabase Auth dashboard for Supabase accounts, or create a dedicated workspace Super Admin account in Roles.
              </div>
            )}

            {recoveryCodes && (
              <div className="rounded-xl border border-[#2E8BFF]/40 bg-[#0F1B2B] p-4 space-y-2">
                <p className="text-xs font-semibold text-[#BFDBFE]">
                  Save these 8 single-use recovery codes now — they will not be shown again:
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs text-[#F3EDE0]">
                  {recoveryCodes.map((code) => (
                    <div key={code} className="rounded-lg border border-[#1E283A] bg-[#0A0D12] px-3 py-2 text-center">
                      {code}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!mfa?.enabled && !enrollData && mfa?.localAccount !== false && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartEnroll()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-5 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Set up Authenticator 2FA</span>
              </button>
            )}

            {enrollData && (
              <form onSubmit={handleVerifyEnroll} className="rounded-xl border border-[#1E283A] bg-[#0A0D12] p-4 space-y-4">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#F3EDE0]">
                    1. Add this key in your authenticator app (Time-based / 6 digits):
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 break-all rounded-lg border border-[#1E283A] bg-[#111620] px-3 py-2 font-mono text-xs text-[#2E8BFF]">
                      {enrollData.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copySecret()}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#233046] bg-[#161D2B] text-[#F3EDE0]"
                      aria-label="Copy secret"
                    >
                      {copiedSecret ? <Check className="h-4 w-4 text-[#2E8BFF]" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="break-all font-mono text-[10px] text-[#6D7A90]">
                    URI: {enrollData.otpauthUri}
                  </p>
                </div>
                <div className="space-y-1.5 max-w-xs">
                  <label className="text-xs font-semibold text-[#C7D0DE]">
                    2. Enter the 6-digit code to activate:
                  </label>
                  <input
                    required
                    inputMode="numeric"
                    maxLength={6}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className={`${INPUT} font-mono tracking-widest`}
                  />
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={busy || verifyCode.length < 6} className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E] disabled:opacity-40">
                    Verify &amp; Enable 2FA
                  </button>
                  <button type="button" onClick={() => setEnrollData(null)} className="px-4 py-2 text-xs text-[#9AA5B8]">
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {mfa?.enabled && (
              <div className="space-y-3 border-t border-[#1E283A] pt-4">
                <p className="text-xs text-[#9AA5B8]">
                  Recovery codes remaining: <strong className="font-mono text-[#F3EDE0]">{mfa.recoveryCodesRemaining}</strong>
                </p>
                <form onSubmit={handleDisableMfa} className="flex flex-col sm:flex-row sm:items-end gap-2.5 max-w-md">
                  <div className="flex-1">
                    <label className="text-xs font-semibold text-[#C7D0DE]">Current 6-digit code (to disable)</label>
                    <input
                      required
                      inputMode="numeric"
                      maxLength={6}
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className={`${INPUT} font-mono`}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || disableCode.length < 6}
                    className="min-h-[42px] rounded-xl border border-[#B88B58]/50 bg-[#1B1712] px-4 text-xs font-semibold text-[#E7C9A4] disabled:opacity-40"
                  >
                    Disable 2FA
                  </button>
                </form>
              </div>
            )}
          </div>

          {policy && (
            <div className="bento-card p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h3 className="font-display text-sm font-bold text-[#F3EDE0]">Mandatory Super Admin 2FA Policy</h3>
                <p className="text-xs text-[#9AA5B8]">
                  Prevents Super Admin accounts from disabling authenticator-app 2FA without updating security policy.
                </p>
              </div>
              {isSuperAdmin ? (
                <label className="flex items-center gap-2 text-xs font-semibold text-[#F3EDE0] cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={policy.requireMfaForSuperAdmin}
                    onChange={() => void handleToggleMfaPolicy()}
                    className="h-4 w-4 accent-[#2E8BFF]"
                  />
                  <span>{policy.requireMfaForSuperAdmin ? 'Required' : 'Optional'}</span>
                </label>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#6D7A90]">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Super Admin only ({policy.requireMfaForSuperAdmin ? 'Required' : 'Optional'})</span>
                </span>
              )}
            </div>
          )}

          <div className="bento-card overflow-x-auto">
            <div className="px-6 py-4 border-b border-[#1E283A]">
              <h3 className="font-display text-sm font-bold text-[#F3EDE0]">Fine-Grained Role Permissions Matrix</h3>
            </div>
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead className="bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
                <tr>
                  <th className="px-6 py-3 font-semibold">Capability</th>
                  <th className="px-4 py-3 font-semibold text-center">Super Admin</th>
                  <th className="px-4 py-3 font-semibold text-center">Admin</th>
                  <th className="px-4 py-3 font-semibold text-center">Staff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E283A]">
                {PERMISSION_MATRIX.map((row) => (
                  <tr key={row.capability}>
                    <td className="px-6 py-3 text-[#C7D0DE]">{row.capability}</td>
                    <td className="px-4 py-3 text-center font-mono">{row.superAdmin ? <span className="text-[#2E8BFF]">Allow</span> : <span className="text-[#6D7A90]">Deny</span>}</td>
                    <td className="px-4 py-3 text-center font-mono">{row.admin ? <span className="text-[#2E8BFF]">Allow</span> : <span className="text-[#6D7A90]">Deny</span>}</td>
                    <td className="px-4 py-3 text-center font-mono">{row.staff ? <span className="text-[#2E8BFF]">Allow</span> : <span className="text-[#6D7A90]">Deny</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'offline' && (
        <div className="space-y-5">
          <div className="bento-card p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-3">
              {isOnline ? <Wifi className="h-5 w-5 text-[#2E8BFF]" /> : <WifiOff className="h-5 w-5 text-[#B88B58]" />}
              <div>
                <h3 className="font-display text-sm font-bold text-[#F3EDE0]">
                  Device status: {isOnline ? 'ONLINE' : 'OFFLINE'}
                </h3>
                <p className="text-xs text-[#9AA5B8]">
                  Workspace snapshots are cached in IndexedDB for offline access. Auth tokens remain strictly in memory.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!isOnline || queue.length === 0}
                onClick={async () => {
                  await onRetryQueue();
                  await loadQueue();
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Sync queue ({queue.length})</span>
              </button>
              <button
                type="button"
                onClick={() => void handleClearCache()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#233046] bg-[#161D2B] px-4 text-xs font-semibold text-[#E7C9A4]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear local cache</span>
              </button>
            </div>
          </div>

          <div className="bento-card p-6 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#F3EDE0]">Queued Offline Changes ({queue.length})</h3>
            {queue.length === 0 ? (
              <p className="text-xs text-[#9AA5B8]">No pending offline mutations waiting to sync.</p>
            ) : (
              <ul className="divide-y divide-[#1E283A] text-xs">
                {queue.map((item) => (
                  <li key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#F3EDE0]">{item.label}</div>
                      <div className="text-[#9AA5B8]">
                        {item.status.toUpperCase()} · Attempts: {item.attempts} {item.lastError ? `· ${item.lastError}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDiscardMutation(item.id)}
                      className="rounded-lg border border-[#233046] px-2.5 py-1 text-[11px] text-[#E7C9A4]"
                    >
                      Discard
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bento-card p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[#F3EDE0]">Install on Android (PWA)</h3>
                <p className="text-xs text-[#9AA5B8]">Run Gavalter AI as a standalone home-screen app, or build the Capacitor APK via GitHub Actions.</p>
              </div>
              <PWAInstallButton />
            </div>
            <ol className="list-decimal list-inside space-y-1 text-xs text-[#C7D0DE]">
              <li>Open the deployed HTTPS link in Google Chrome on your Android phone.</li>
              <li>Tap the browser menu (three dots) in the top-right corner.</li>
              <li>Choose &ldquo;Install app&rdquo; or &ldquo;Add to Home screen&rdquo; and confirm.</li>
            </ol>
          </div>

          <div className="bento-card p-6 space-y-4">
            <div>
              <h3 className="font-display text-sm font-bold text-[#F3EDE0]">Android APK Backend Endpoint (HTTPS)</h3>
              <p className="text-xs text-[#9AA5B8]">
                Leave blank on web (uses same-origin). On the native Android APK, enter your deployed HTTPS server URL.
                HTTP is blocked except localhost. Never enter API keys here.
              </p>
            </div>
            <form onSubmit={handleSaveApiBase} className="flex flex-col sm:flex-row gap-2.5">
              <input
                value={apiBaseInput}
                onChange={(e) => setApiBaseInput(e.target.value)}
                placeholder="https://app.gavalter.store"
                className="flex-1 rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm font-mono text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[42px] rounded-xl border border-[#233046] bg-[#161D2B] px-4 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
              >
                Save URL
              </button>
            </form>
          </div>

          {isAdmin && (
            <div className="bento-card p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h3 className="font-display text-sm font-bold text-[#F3EDE0]">Workspace Backup Export</h3>
                <p className="text-xs text-[#9AA5B8]">
                  Download a sanitized JSON snapshot of authorized business records (excludes password hashes and MFA secrets).
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExportBackup()}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl border border-[#233046] bg-[#161D2B] px-4 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Backup JSON</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Confirmation dialog before writing to an existing Google Sheet */}
      {confirmSyncOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          onClick={() => setConfirmSyncOpen(false)}
        >
          <div className="bento-card w-full max-w-md p-6 space-y-4 text-[#F3EDE0]" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-lg font-bold">Confirm Google Sheets sync</h3>
            <p className="text-xs leading-relaxed text-[#C7D0DE]">
              This will upsert current workspace records across 11 tabs ({sheetTabs.join(', ')}) in spreadsheet{' '}
              <span className="font-mono text-[#2E8BFF]">{sheetsConfig?.spreadsheetTitle || sheetsConfig?.spreadsheetId}</span>.
              Matching record IDs in column A will be updated; unrelated rows and tabs will remain intact.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSyncOpen(false)}
                className="rounded-xl border border-[#233046] px-4 py-2 text-xs text-[#9AA5B8]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedSync()}
                className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E]"
              >
                Confirm &amp; Sync
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
