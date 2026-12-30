import { useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Phone,
  Mail,
  MapPin,
  Edit3,
  Trash2,
  Check,
  CalendarClock,
  MessageSquare,
  ShieldCheck,
  UserCheck,
  FileText,
} from 'lucide-react';
import type { AuthUser, Lead, LeadStage, LogType } from '../types';
import {
  LEAD_STAGES,
  STAGE_META,
  formatRelativeTime,
  formatShortDate,
  formatUgx,
} from '../lib/format';
import { api } from '../lib/api';

interface LeadDetailDrawerProps {
  lead: Lead | null;
  user?: AuthUser;
  onClose: () => void;
  onEdit: (lead: Lead) => void;
  onChanged: () => Promise<void>;
  onApprovalQueued?: () => void;
  onCreateQuoteForLead?: (leadId: string) => void;
}

const LOG_TYPE_LABELS: Record<LogType, string> = {
  note: 'Note',
  call: 'Call',
  followup: 'Follow-up',
  email: 'Email',
  visit: 'Visit',
};

export function LeadDetailDrawer({
  lead,
  user,
  onClose,
  onEdit,
  onChanged,
  onApprovalQueued,
  onCreateQuoteForLead,
}: LeadDetailDrawerProps) {
  const isAdmin = !user || user.role === 'admin';
  const [logType, setLogType] = useState<LogType>('call');
  const [summary, setSummary] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [converting, setConverting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleConvertToCustomer = async () => {
    if (!lead) return;
    setConverting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.convertLeadToCustomer(lead.id);
      setNotice(
        res.alreadyConverted
          ? `${lead.companyName} is already linked as a customer account.`
          : `Converted ${lead.companyName} to a customer account.`
      );
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not convert lead to customer.');
    } finally {
      setConverting(false);
    }
  };

  const handleStageChange = async (stage: LeadStage) => {
    if (!lead || stage === lead.stage) return;
    setError(null);
    try {
      await api.updateLead(lead.id, { stage });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update stage.');
    }
  };

  const handleAddLog = async (e: FormEvent) => {
    e.preventDefault();
    if (!lead || !summary.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.addLeadLog(lead.id, {
        type: logType,
        summary: summary.trim(),
        dueDate: logType === 'followup' && dueDate ? new Date(`${dueDate}T09:00:00`).toISOString() : null,
      });
      setSummary('');
      setDueDate('');
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleFollowUp = async (logId: string, completed: boolean) => {
    if (!lead) return;
    try {
      await api.toggleFollowUp(lead.id, logId, completed);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update task.');
    }
  };

  const handleDelete = async () => {
    if (!lead) return;
    setError(null);
    setNotice(null);
    try {
      if (!isAdmin) {
        await api.createApproval({
          actionType: 'delete_lead',
          title: `Delete lead: ${lead.companyName}`,
          summary: `Requested permanent removal of ${lead.companyName} (${lead.stage}).`,
          source: 'user',
          payload: {
            leadId: lead.id,
            companyName: lead.companyName,
          },
        });
        setConfirmDelete(false);
        setNotice(`Deletion request for ${lead.companyName} queued for Admin approval.`);
        onApprovalQueued?.();
        return;
      }
      await api.deleteLead(lead.id);
      setConfirmDelete(false);
      onClose();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete lead.');
    }
  };

  return (
    <AnimatePresence>
      {lead && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex justify-end bg-[#04060A]/75 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-lg flex-col border-l border-[#1E283A] bg-[#0D1119] text-[#F3EDE0] shadow-2xl"
            aria-label="Lead details"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[#1E283A] px-6 py-5">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold truncate">{lead.companyName}</h3>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9AA5B8]">
                  {lead.contactName && <span>{lead.contactName}</span>}
                  {lead.industry && (
                    <>
                      {lead.contactName && <span aria-hidden="true">·</span>}
                      <span>{lead.industry}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{lead.source}</span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onEdit(lead)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B] hover:text-[#F3EDE0]"
                  aria-label="Edit lead"
                  title="Edit lead"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
                  aria-label="Close drawer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {notice && (
                <div className="rounded-xl border border-[#2E8BFF]/40 bg-[#0F1B2B] px-3.5 py-2.5 text-xs font-medium text-[#BFDBFE]">
                  {notice}
                </div>
              )}
              {error && (
                <div className="rounded-xl border border-[#B88B58]/50 bg-[#1B1712] px-3.5 py-2.5 text-xs font-medium text-[#E7C9A4]">
                  {error}
                </div>
              )}

              {/* Stage Selector */}
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
                  Pipeline stage
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {LEAD_STAGES.map((stage) => {
                    const active = lead.stage === stage;
                    return (
                      <button
                        key={stage}
                        type="button"
                        onClick={() => void handleStageChange(stage)}
                        className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#2E8BFF] text-[#07101E]'
                            : 'border border-[#1E283A] bg-[#111620] text-[#9AA5B8] hover:border-[#2E8BFF]/40 hover:text-[#F3EDE0]'
                        }`}
                      >
                        {STAGE_META[stage].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Key Contact & Deal Summary */}
              <div className="grid grid-cols-1 gap-3 border-t border-[#1E283A] pt-5 sm:grid-cols-2 text-sm">
                <div className="flex items-center gap-2.5 text-[#C7D0DE]">
                  <Phone className="h-4 w-4 text-[#6D7A90] shrink-0" />
                  <span className="font-mono text-xs tabular-nums truncate">
                    {lead.phone || 'No phone recorded'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 text-[#C7D0DE]">
                  <Mail className="h-4 w-4 text-[#6D7A90] shrink-0" />
                  <span className="text-xs truncate">{lead.email || 'No email recorded'}</span>
                </div>
                <div className="flex items-center gap-2.5 text-[#C7D0DE]">
                  <MapPin className="h-4 w-4 text-[#6D7A90] shrink-0" />
                  <span className="text-xs truncate">{lead.location || 'Uganda'}</span>
                </div>
                <div className="flex items-center gap-2.5 text-[#C7D0DE]">
                  <CalendarClock className="h-4 w-4 text-[#B88B58] shrink-0" />
                  <span className="text-xs truncate">
                    Follow-up: {formatShortDate(lead.nextFollowUpAt)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#1E283A] bg-[#111620] px-4 py-3 text-xs">
                <div>
                  <span className="text-[#9AA5B8]">Interest: </span>
                  <span className="font-semibold text-[#F3EDE0]">{lead.productInterest}</span>
                </div>
                <span className="font-mono font-semibold text-[#2E8BFF] tabular-nums">
                  {formatUgx(lead.estimatedValueUgx)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={converting}
                  onClick={() => void handleConvertToCustomer()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#233046] bg-[#161D2B] px-3.5 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 disabled:opacity-50"
                >
                  <UserCheck className="h-3.5 w-3.5 text-[#2E8BFF]" />
                  <span>{converting ? 'Converting...' : 'Convert to customer'}</span>
                </button>
                {onCreateQuoteForLead && (
                  <button
                    type="button"
                    onClick={() => onCreateQuoteForLead(lead.id)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2E8BFF] px-3.5 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>New quotation</span>
                  </button>
                )}
              </div>

              {lead.notes && (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
                    Overview note
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#C7D0DE]">
                    {lead.notes}
                  </p>
                </div>
              )}

              {/* Log Call / Note / Follow-up Form */}
              <form onSubmit={handleAddLog} className="border-t border-[#1E283A] pt-5 space-y-3">
                <div className="text-xs font-bold text-[#F3EDE0]">Log call, note or follow-up</div>

                <div className="flex flex-wrap gap-1.5">
                  {(['call', 'followup', 'note', 'email', 'visit'] as LogType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setLogType(t)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        logType === t
                          ? 'bg-[#2E8BFF] font-semibold text-[#07101E]'
                          : 'border border-[#1E283A] bg-[#111620] text-[#9AA5B8] hover:text-[#F3EDE0]'
                      }`}
                    >
                      {LOG_TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>

                {logType === 'followup' && (
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2 text-xs text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
                  />
                )}

                <textarea
                  rows={2}
                  required
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder={
                    logType === 'followup'
                      ? 'What should you follow up on?'
                      : `Write ${LOG_TYPE_LABELS[logType].toLowerCase()} summary...`
                  }
                  className="w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={submitting || !summary.trim()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#233046] bg-[#161D2B] px-4 py-2 text-xs font-bold text-[#F3EDE0] transition-colors hover:border-[#2E8BFF]/60 disabled:opacity-40"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-[#2E8BFF]" />
                  <span>{submitting ? 'Saving...' : `Save ${LOG_TYPE_LABELS[logType].toLowerCase()}`}</span>
                </button>
              </form>

              {/* Activity Timeline */}
              <div className="border-t border-[#1E283A] pt-5">
                <div className="text-xs font-bold text-[#F3EDE0]">Call &amp; follow-up log</div>
                {lead.logs.length === 0 ? (
                  <p className="mt-2 text-xs text-[#6D7A90]">
                    No calls, notes, or follow-ups logged yet for this lead.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-[#1E283A]">
                    {lead.logs.map((entry) => (
                      <li key={entry.id} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[11px] text-[#9AA5B8]">
                            <span className="font-semibold text-[#B88B58]">
                              {LOG_TYPE_LABELS[entry.type]}
                            </span>
                            {entry.dueDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Due {formatShortDate(entry.dueDate)}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{formatRelativeTime(entry.createdAt)}</span>
                          </div>
                          <p
                            className={`mt-1 text-sm ${
                              entry.type === 'followup' && entry.completed
                                ? 'line-through text-[#5C6980]'
                                : 'text-[#F3EDE0]'
                            }`}
                          >
                            {entry.summary}
                          </p>
                        </div>
                        {entry.type === 'followup' && (
                          <button
                            type="button"
                            onClick={() => void handleToggleFollowUp(entry.id, !entry.completed)}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                              entry.completed
                                ? 'bg-[#2E8BFF]/20 text-[#2E8BFF]'
                                : 'border border-[#1E283A] bg-[#111620] text-[#9AA5B8] hover:border-[#2E8BFF] hover:text-[#2E8BFF]'
                            }`}
                            title={entry.completed ? 'Reopen follow-up' : 'Mark completed'}
                            aria-label={entry.completed ? 'Reopen follow-up' : 'Mark completed'}
                          >
                            <Check className="h-4 w-4" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Footer Delete Control */}
            <div className="flex items-center justify-between gap-3 border-t border-[#1E283A] px-6 py-4">
              {confirmDelete ? (
                <div className="flex w-full items-center justify-between gap-3">
                  <span className="text-xs font-medium text-[#E7C9A4]">
                    {isAdmin ? 'Delete this lead permanently?' : 'Send delete request to Admin?'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#9AA5B8] hover:bg-[#161D2B]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete()}
                      className="rounded-lg bg-[#B88B58] px-3 py-1.5 text-xs font-bold text-[#0A0D12] hover:bg-[#C9A071]"
                    >
                      {isAdmin ? 'Delete' : 'Submit request'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B88B58] hover:underline"
                  >
                    {isAdmin ? <Trash2 className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                    <span>{isAdmin ? 'Delete lead' : 'Request delete approval'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(lead)}
                    className="rounded-xl border border-[#233046] bg-[#161D2B] px-4 py-2 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                  >
                    Edit details
                  </button>
                </>
              )}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
