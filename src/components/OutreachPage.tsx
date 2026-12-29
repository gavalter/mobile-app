import { useState } from 'react';
import {
  Send,
  CalendarClock,
  Loader2,
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatShortDate } from '../lib/format';
import type { Lead, SalesIntelligenceResult } from '../types';

interface OutreachPageProps {
  leads: Lead[];
  onOpenLead: (leadId: string) => void;
  onApprovalQueued: () => void;
}

export function OutreachPage({ leads, onOpenLead, onApprovalQueued }: OutreachPageProps) {
  const [channel, setChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [selectedLeadId, setSelectedLeadId] = useState<string>('');
  const [context, setContext] = useState('');
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState<SalesIntelligenceResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeLeads = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
  const scheduledFollowUps = activeLeads
    .filter((l) => Boolean(l.nextFollowUpAt))
    .sort((a, b) => new Date(a.nextFollowUpAt!).getTime() - new Date(b.nextFollowUpAt!).getTime());

  const selectedLead = leads.find((l) => l.id === selectedLeadId) || null;

  const generateDraft = async () => {
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = (await api.aiIntelligence({
        capability: 'sales_intelligence',
        channel,
        targetLeadName: selectedLead?.companyName || undefined,
        customPrompt: context.trim() || undefined,
      })) as SalesIntelligenceResult;
      setDraft(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not draft message.');
    } finally {
      setGenerating(false);
    }
  };

  const queueForApproval = async () => {
    if (!draft?.draftMessage) return;
    setQueueing(true);
    setError(null);
    setNotice(null);
    try {
      const label = channel === 'whatsapp' ? 'WhatsApp' : 'Email';
      await api.createApproval({
        actionType: channel === 'whatsapp' ? 'send_whatsapp' : 'send_email',
        title: `Send ${label} to ${selectedLead?.companyName || draft.targetLeadName}`,
        summary: draft.draftMessage.slice(0, 180),
        source: 'ai',
        payload: {
          leadId: selectedLead?.id || null,
          recipient: selectedLead
            ? channel === 'whatsapp'
              ? selectedLead.phone || selectedLead.companyName
              : selectedLead.email || selectedLead.companyName
            : draft.targetLeadName,
          subject: draft.subject || '',
          message: draft.draftMessage,
        },
      });
      setNotice(`${label} draft queued in Approval Queue. Nothing is sent without explicit Admin approval.`);
      onApprovalQueued();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not queue draft.');
    } finally {
      setQueueing(false);
    }
  };

  const handleCopy = async () => {
    if (!draft?.draftMessage) return;
    try {
      await navigator.clipboard.writeText(draft.draftMessage);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-6">
      <div className="bento-card p-6 space-y-1">
        <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
          Approval-Gated Outreach
        </p>
        <h2 className="font-display text-2xl font-bold text-[#F3EDE0]">Follow-ups &amp; outreach</h2>
        <p className="text-xs text-[#9AA5B8]">
          Prepare personalised WhatsApp and email drafts using Gemini. Messages require human approval in the Approval Queue before logging/dispatching.
        </p>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Scheduled Follow-ups */}
        <div className="bento-card p-6 lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#F3EDE0]">Scheduled follow-ups</h3>
            <CalendarClock className="h-4 w-4 text-[#B88B58]" />
          </div>

          {scheduledFollowUps.length === 0 ? (
            <div className="rounded-xl border border-[#1E283A] bg-[#0A0D12] p-8 text-center text-xs text-[#9AA5B8]">
              No follow-up dates scheduled yet. Set follow-up dates on leads inside the CRM.
            </div>
          ) : (
            <ul className="divide-y divide-[#1E283A]">
              {scheduledFollowUps.map((lead) => (
                <li key={lead.id} className="py-3 flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenLead(lead.id)}
                    className="min-w-0 text-left group"
                  >
                    <p className="text-sm font-semibold text-[#F3EDE0] group-hover:text-[#2E8BFF] truncate">
                      {lead.companyName}
                    </p>
                    <p className="text-xs text-[#9AA5B8]">
                      Due {formatShortDate(lead.nextFollowUpAt)} · {lead.stage}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedLeadId(lead.id)}
                    className="shrink-0 rounded-lg border border-[#233046] bg-[#161D2B] px-2.5 py-1 text-[11px] font-semibold text-[#2E8BFF] hover:border-[#2E8BFF]/60"
                  >
                    Draft
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* AI Composer */}
        <div className="bento-card p-6 lg:col-span-7 space-y-4">
          <h3 className="font-display text-base font-bold text-[#F3EDE0]">AI Outreach Composer</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#C7D0DE]">Channel</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as 'whatsapp' | 'email')}
                className="mt-1 w-full min-h-[42px] rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 text-sm text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#C7D0DE]">Prospect</label>
              <select
                value={selectedLeadId}
                onChange={(e) => setSelectedLeadId(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 text-sm text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
              >
                <option value="">General industrial buyer</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.companyName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#C7D0DE]">Context or objective</label>
            <textarea
              rows={2}
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="e.g. Follow up after demo inquiry on Handheld Inkjet Batch Printer..."
              className="mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={generating}
            onClick={() => void generateDraft()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-5 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>{generating ? 'Drafting...' : 'Prepare personalised draft'}</span>
          </button>

          {draft && (
            <div className="space-y-3 border-t border-[#1E283A] pt-4">
              {draft.subject && (
                <p className="text-xs font-semibold text-[#F3EDE0]">Subject: {draft.subject}</p>
              )}
              <pre className="whitespace-pre-wrap rounded-xl border border-[#1E283A] bg-[#0A0D12] p-4 font-sans text-sm leading-relaxed text-[#F3EDE0]">
                {draft.draftMessage}
              </pre>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={queueing}
                  onClick={() => void queueForApproval()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{queueing ? 'Queueing...' : 'Queue for human approval'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#233046] bg-[#161D2B] px-4 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#2E8BFF]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy text'}</span>
                </button>
              </div>
              <p className="text-[11px] text-[#6D7A90]">
                No external email/WhatsApp sender is wired yet. Approved messages are logged in the CRM audit history for manual dispatch.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
