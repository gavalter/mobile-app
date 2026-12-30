import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import type { ApprovalRequest, AuthUser } from '../types';

interface ApprovalsPageProps {
  user: AuthUser;
  onChanged: () => Promise<void>;
}

const ACTION_LABELS: Record<ApprovalRequest['actionType'], string> = {
  send_whatsapp: 'WhatsApp Message',
  send_email: 'Email Draft',
  update_product_price: 'Price Change',
  delete_lead: 'Delete Lead',
  confirm_order_payment: 'Confirm Payment',
  create_quote: 'Create Quotation',
};

export function ApprovalsPage({ user, onChanged }: ApprovalsPageProps) {
  const isAdmin = user.role === 'admin' || user.role === 'super_admin';
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getApprovals();
      setApprovals(res.approvals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load approval queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const decide = async (id: string, decision: 'approve' | 'reject') => {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.decideApproval(id, decision, reviewNotes[id] || '');
      setNotice(
        decision === 'approve'
          ? `Approved & executed: ${res.approval.executionResult || res.approval.title}`
          : `Rejected: ${res.approval.title}`
      );
      await load();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process approval.');
    } finally {
      setBusyId(null);
    }
  };

  const pending = approvals.filter((a) => a.status === 'pending');
  const resolved = approvals.filter((a) => a.status !== 'pending');

  return (
    <div className="space-y-6">
      <div className="bento-card p-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
            Human-in-the-Loop Control
          </p>
          <h2 className="font-display text-2xl font-bold text-[#F3EDE0]">Approval queue</h2>
          <p className="text-xs text-[#9AA5B8]">
            Every AI-prepared message, price edit, lead deletion, quotation, or payment confirmation waits here for explicit Admin sign-off and audit logging.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#233046] bg-[#161D2B] px-3.5 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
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

      {loading ? (
        <div className="bento-card h-48 animate-pulse" />
      ) : (
        <>
          <div className="space-y-3">
            <h3 className="font-display text-sm font-bold text-[#F3EDE0]">
              Pending review ({pending.length})
            </h3>
            {pending.length === 0 ? (
              <div className="bento-card p-10 text-center space-y-2">
                <ShieldCheck className="mx-auto h-8 w-8 text-[#2E8BFF]" />
                <p className="text-sm font-semibold text-[#F3EDE0]">No actions awaiting approval</p>
                <p className="text-xs text-[#9AA5B8]">
                  Draft outreach messages, propose price changes, or queue quotations from their modules to review them here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pending.map((item) => (
                  <div key={item.id} className="bento-card p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[11px] uppercase tracking-wider text-[#B88B58]">
                          {ACTION_LABELS[item.actionType]} · Source: {item.source.toUpperCase()} · Requested by {item.requestedByName}
                        </p>
                        <h4 className="mt-1 font-display text-base font-bold text-[#F3EDE0]">
                          {item.title}
                        </h4>
                      </div>
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#9AA5B8]">
                        <Clock className="h-3.5 w-3.5" />
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>

                    {item.summary && (
                      <p className="text-xs leading-relaxed text-[#C7D0DE]">{item.summary}</p>
                    )}

                    <pre className="overflow-x-auto rounded-xl border border-[#1E283A] bg-[#0A0D12] p-3 font-mono text-[11px] text-[#9AA5B8]">
                      {JSON.stringify(item.payload, null, 2)}
                    </pre>

                    {isAdmin ? (
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-[#1E283A]">
                        <input
                          value={reviewNotes[item.id] || ''}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          placeholder="Optional review note for audit log..."
                          className="flex-1 rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 py-2 text-xs text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void decide(item.id, 'reject')}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#B88B58]/50 bg-[#1B1712] px-4 text-xs font-semibold text-[#E7C9A4] hover:border-[#B88B58]"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void decide(item.id, 'approve')}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Approve &amp; execute</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#6D7A90]">
                        Waiting for Administrator review before execution.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {resolved.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display text-sm font-bold text-[#F3EDE0]">
                Decision history ({resolved.length})
              </h3>
              <div className="bento-card divide-y divide-[#1E283A]">
                {resolved.map((item) => (
                  <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <span
                        className={`font-mono uppercase font-semibold ${
                          item.status === 'executed' || item.status === 'approved'
                            ? 'text-[#2E8BFF]'
                            : 'text-[#B88B58]'
                        }`}
                      >
                        {item.status}
                      </span>{' '}
                      <span className="font-semibold text-[#F3EDE0]">{item.title}</span>
                      <p className="text-[#9AA5B8]">
                        {item.executionResult}
                        {item.reviewNote ? ` · Note: ${item.reviewNote}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-[#6D7A90] shrink-0">
                      {item.reviewedByName || 'Admin'} · {item.reviewedAt ? formatRelativeTime(item.reviewedAt) : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
