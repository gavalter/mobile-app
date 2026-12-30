import { useEffect, useState, type FormEvent } from 'react';
import {
  Shield,
  Users,
  Settings,
  ScrollText,
  Plus,
  X,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import type { AuditEntry, AuthUser, BusinessSettings, TeamMember, UserRole } from '../types';

type Tab = 'team' | 'settings' | 'audit';

const INPUT =
  'mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none';

export function RolesPage({ user }: { user: AuthUser }) {
  const isAdmin = user.role === 'admin';
  const [tab, setTab] = useState<Tab>('team');
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('sales');
  const [resetTarget, setResetTarget] = useState<TeamMember | null>(null);
  const [resetPass, setResetPass] = useState('');

  const loadAll = async () => {
    setError(null);
    try {
      const [tRes, sRes] = await Promise.all([api.getTeam(), api.getSettings()]);
      setMembers(tRes.members);
      setSettings(sRes.settings);
      if (isAdmin) {
        const aRes = await api.getAuditLog();
        setAudit(aRes.entries);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.createTeamMember({
        name: newName.trim(),
        email: newEmail.trim(),
        password: newPass,
        role: newRole,
      });
      setAddOpen(false);
      setNewName('');
      setNewEmail('');
      setNewPass('');
      setNewRole('sales');
      setNotice('Team member added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add team member.');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleToggle = async (member: TeamMember) => {
    const nextRole: UserRole = member.role === 'admin' ? 'sales' : 'admin';
    setError(null);
    setNotice(null);
    try {
      await api.updateTeamRole(member.id, nextRole);
      setNotice(`Updated ${member.email} to ${nextRole}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update role.');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPass.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.resetMemberPassword(resetTarget.id, resetPass);
      setNotice(`Reset password for ${resetTarget.email}.`);
      setResetTarget(null);
      setResetPass('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      setNotice('Business settings saved and audit-logged.');
      if (isAdmin) {
        const aRes = await api.getAuditLog();
        setAudit(aRes.entries);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const filteredAudit = audit.filter((a) => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      a.action.toLowerCase().includes(q) ||
      a.details.toLowerCase().includes(q) ||
      a.actorName.toLowerCase().includes(q) ||
      a.entityType.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="bento-card p-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
            Access Control &amp; Settings
          </p>
          <h2 className="font-display text-2xl font-bold text-[#F3EDE0]">Team, roles &amp; audit</h2>
          <p className="text-xs text-[#9AA5B8]">
            Manage Admin and Sales agent permissions, company details, and the chronological audit trail.
          </p>
        </div>
        {isAdmin && tab === 'team' && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
          >
            <Plus className="h-4 w-4" />
            <span>Add team member</span>
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-6 border-b border-[#1E283A] px-1">
        {[
          { id: 'team' as Tab, label: 'Team & Roles', icon: Users },
          { id: 'settings' as Tab, label: 'Business Settings', icon: Settings },
          ...(isAdmin ? [{ id: 'audit' as Tab, label: `Audit Log (${audit.length})`, icon: ScrollText }] : []),
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex min-h-[44px] items-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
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

      {tab === 'team' && (
        <div className="bento-card overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-[#1E283A] bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
              <tr>
                <th className="px-6 py-3.5 font-semibold">Member</th>
                <th className="px-4 py-3.5 font-semibold">Role</th>
                <th className="px-4 py-3.5 font-semibold">Permissions</th>
                {isAdmin && <th className="px-6 py-3.5 font-semibold text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E283A]">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="px-6 py-4">
                    <div className="font-semibold text-[#F3EDE0]">{m.name}</div>
                    <div className="text-[11px] text-[#9AA5B8]">{m.email}</div>
                  </td>
                  <td className="px-4 py-4">
                    <span
                      className={`font-mono uppercase tracking-wider font-semibold ${
                        m.role === 'admin' ? 'text-[#2E8BFF]' : 'text-[#B88B58]'
                      }`}
                    >
                      {m.role === 'admin' ? 'Admin' : 'Sales'}
                    </span>
                  </td>
                  <td className="px-4 py-4 text-[#9AA5B8]">
                    {m.role === 'admin'
                      ? 'Full access · Session policy · Approvals · Pricing · Payments · Audit'
                      : 'CRM & Drafts · Proposals routed to Admin approval'}
                  </td>
                  {isAdmin && (
                    <td className="px-6 py-4 text-right">
                      {m.id !== user.id && m.id !== 'env-admin' ? (
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(m);
                              setResetPass('');
                              setError(null);
                            }}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#233046] bg-[#161D2B] px-2.5 text-xs font-semibold text-[#C7D0DE] hover:border-[#2E8BFF]/60"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Reset Password</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRoleToggle(m)}
                            className="min-h-[32px] rounded-lg border border-[#233046] bg-[#161D2B] px-3 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                          >
                            Switch to {m.role === 'admin' ? 'Sales' : 'Admin'}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#6D7A90]">Current session</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'settings' && settings && (
        <form onSubmit={handleSaveSettings} className="bento-card p-6 max-w-2xl space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#C7D0DE]">Business name</label>
              <input
                disabled={!isAdmin}
                value={settings.businessName}
                onChange={(e) => setSettings({ ...settings, businessName: e.target.value })}
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#C7D0DE]">Location</label>
              <input
                disabled={!isAdmin}
                value={settings.location}
                onChange={(e) => setSettings({ ...settings, location: e.target.value })}
                className={INPUT}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#C7D0DE]">Contact email</label>
              <input
                disabled={!isAdmin}
                type="email"
                value={settings.contactEmail}
                onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                placeholder="sales@gavalter.store"
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#C7D0DE]">Contact phone</label>
              <input
                disabled={!isAdmin}
                value={settings.contactPhone}
                onChange={(e) => setSettings({ ...settings, contactPhone: e.target.value })}
                placeholder="+256 ..."
                className={`${INPUT} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#C7D0DE]">Quote validity (days)</label>
              <input
                disabled={!isAdmin}
                type="number"
                min="1"
                max="365"
                value={settings.quoteValidityDays}
                onChange={(e) =>
                  setSettings({ ...settings, quoteValidityDays: Number(e.target.value) || 14 })
                }
                className={`${INPUT} font-mono tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#C7D0DE]">Payment instructions</label>
            <textarea
              disabled={!isAdmin}
              rows={2}
              value={settings.paymentInstructions}
              onChange={(e) => setSettings({ ...settings, paymentInstructions: e.target.value })}
              placeholder="MTN MoMo / Bank details shown on approved quotes"
              className={INPUT}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#C7D0DE]">Delivery policy</label>
            <textarea
              disabled={!isAdmin}
              rows={2}
              value={settings.deliveryPolicy}
              onChange={(e) => setSettings({ ...settings, deliveryPolicy: e.target.value })}
              placeholder="Kampala & upcountry dispatch terms"
              className={INPUT}
            />
          </div>

          {isAdmin ? (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-5 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
            >
              <Shield className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save business settings'}</span>
            </button>
          ) : (
            <p className="text-xs text-[#6D7A90]">Only an Admin can edit business settings.</p>
          )}
        </form>
      )}

      {tab === 'audit' && isAdmin && (
        <div className="bento-card p-6 space-y-4">
          <input
            type="search"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Filter audit log by action, user, entity..."
            className="w-full max-w-md rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
          />

          {filteredAudit.length === 0 ? (
            <p className="text-xs text-[#9AA5B8] py-8 text-center">No matching audit entries recorded.</p>
          ) : (
            <ul className="divide-y divide-[#1E283A] text-xs">
              {filteredAudit.map((e) => (
                <li key={e.id} className="py-3 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
                  <div className="min-w-0">
                    <span className="font-mono text-[#B88B58]">{e.action}</span>{' '}
                    <span className="text-[#6D7A90]">· {e.actorName} ({e.actorRole})</span>
                    <p className="mt-0.5 text-[#C7D0DE]">{e.details}</p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#6D7A90]">
                    {formatRelativeTime(e.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          onClick={() => setAddOpen(false)}
        >
          <div className="bento-card w-full max-w-md p-6 text-[#F3EDE0]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold">Add team member</h3>
              <button type="button" onClick={() => setAddOpen(false)} className="text-[#9AA5B8]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAddMember} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#C7D0DE]">Full name</label>
                <input required value={newName} onChange={(e) => setNewName(e.target.value)} className={INPUT} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#C7D0DE]">Email</label>
                <input required type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className={INPUT} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#C7D0DE]">Password (min 8 chars)</label>
                <input required minLength={8} type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} className={INPUT} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#C7D0DE]">Role</label>
                <select value={newRole} onChange={(e) => setNewRole(e.target.value as UserRole)} className={INPUT}>
                  <option value="sales">Sales Staff (Approval-gated)</option>
                  <option value="admin">Admin (Full control)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddOpen(false)} className="px-4 py-2 text-xs text-[#9AA5B8]">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E]"
                >
                  {saving ? 'Adding...' : 'Create account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          onClick={() => setResetTarget(null)}
        >
          <div className="bento-card w-full max-w-md p-6 text-[#F3EDE0]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold">Reset password</h3>
                <p className="mt-1 text-xs text-[#9AA5B8]">{resetTarget.name} · {resetTarget.email}</p>
              </div>
              <button type="button" onClick={() => setResetTarget(null)} className="text-[#9AA5B8]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#C7D0DE]">New password (min 8 chars)</label>
                <input
                  required
                  minLength={8}
                  type="password"
                  autoComplete="new-password"
                  value={resetPass}
                  onChange={(e) => setResetPass(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className={INPUT}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setResetTarget(null)} className="px-4 py-2 text-xs text-[#9AA5B8]">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E]"
                >
                  {saving ? 'Resetting...' : 'Reset password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
