import { useState } from 'react';
import {
  FileText,
  Users,
  MessageSquare,
  Calculator,
  Loader2,
  AlertTriangle,
  Copy,
  Check,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatUgx } from '../lib/format';
import type {
  ExecutiveBriefingResult,
  FinancialIntelligenceResult,
  Lead,
  LeadIntelligenceResult,
  LeadTemperature,
  SalesIntelligenceResult,
} from '../types';

type IntelTab = 'executive' | 'leads' | 'sales' | 'financial';
type SalesChannel = 'whatsapp' | 'email' | 'objection_handling' | 'conversion_analysis';

interface IntelligencePageProps {
  leads: Lead[];
  onOpenAssistant: () => void;
  onGoToLeads: () => void;
}

const TEMP_LABELS: Record<LeadTemperature, string> = {
  high_potential: 'High Potential',
  interested: 'Interested',
  cold: 'Cold',
  unresponsive: 'Unresponsive',
};

const TEMP_COLORS: Record<LeadTemperature, string> = {
  high_potential: 'text-[#2E8BFF]',
  interested: 'text-[#F3EDE0]',
  cold: 'text-[#9AA5B8]',
  unresponsive: 'text-[#B88B58]',
};

export function IntelligencePage({ leads, onOpenAssistant, onGoToLeads }: IntelligencePageProps) {
  const [activeTab, setActiveTab] = useState<IntelTab>('executive');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [briefing, setBriefing] = useState<ExecutiveBriefingResult | null>(null);
  const [leadIntel, setLeadIntel] = useState<LeadIntelligenceResult | null>(null);
  const [salesIntel, setSalesIntel] = useState<SalesIntelligenceResult | null>(null);
  const [financialIntel, setFinancialIntel] = useState<FinancialIntelligenceResult | null>(null);

  const [salesChannel, setSalesChannel] = useState<SalesChannel>('whatsapp');
  const [targetLeadName, setTargetLeadName] = useState('');
  const [salesPrompt, setSalesPrompt] = useState('');
  const [copiedDraft, setCopiedDraft] = useState(false);

  const runExecutive = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = (await api.aiIntelligence({ capability: 'executive_briefing' })) as ExecutiveBriefingResult;
      setBriefing(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate executive briefing.');
    } finally {
      setLoading(false);
    }
  };

  const runLeads = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = (await api.aiIntelligence({ capability: 'lead_intelligence' })) as LeadIntelligenceResult;
      setLeadIntel(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run lead intelligence.');
    } finally {
      setLoading(false);
    }
  };

  const runSales = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = (await api.aiIntelligence({
        capability: 'sales_intelligence',
        channel: salesChannel,
        targetLeadName: targetLeadName.trim() || undefined,
        customPrompt: salesPrompt.trim() || undefined,
      })) as SalesIntelligenceResult;
      setSalesIntel(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run sales intelligence.');
    } finally {
      setLoading(false);
    }
  };

  const runFinancial = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = (await api.aiIntelligence({ capability: 'financial_intelligence' })) as FinancialIntelligenceResult;
      setFinancialIntel(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run financial intelligence.');
    } finally {
      setLoading(false);
    }
  };

  const copyDraft = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDraft(true);
      window.setTimeout(() => setCopiedDraft(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const tabs: Array<{ id: IntelTab; label: string; icon: typeof FileText }> = [
    { id: 'executive', label: 'Executive Briefing', icon: FileText },
    { id: 'leads', label: 'Lead Intelligence', icon: Users },
    { id: 'sales', label: 'Sales Intelligence', icon: MessageSquare },
    { id: 'financial', label: 'Financial Intelligence', icon: Calculator },
  ];

  return (
    <div className="space-y-6">
      {/* Header summary strip */}
      <div className="bento-card p-6 sm:p-7 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1.5 max-w-2xl">
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
            GAVALTER Intelligence OS
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F3EDE0]">
            Real-data business intelligence
          </h2>
          <p className="text-sm text-[#9AA5B8]">
            Generate daily briefings, prioritize prospects, draft outreach, and inspect deterministic product margins. Every output is strictly grounded in authorized workspace records with zero fabricated numbers.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenAssistant}
            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl border border-[#233046] bg-[#161D2B] px-4 py-2 text-xs font-semibold text-[#F3EDE0] transition-colors hover:border-[#2E8BFF]/60 hover:text-[#2E8BFF]"
          >
            <MessageSquare className="h-4 w-4" />
            <span>Open Assistant</span>
          </button>
        </div>
      </div>

      {/* Clean underline tabs */}
      <div className="flex items-center gap-6 overflow-x-auto border-b border-[#1E283A] px-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setError(null);
              }}
              className={`relative flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-xs sm:text-sm font-semibold transition-colors ${
                active ? 'text-[#2E8BFF]' : 'text-[#9AA5B8] hover:text-[#F3EDE0]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {active && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#2E8BFF]" />}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl border border-[#B88B58]/40 bg-[#1B1712] p-4 text-xs text-[#E7C9A4] flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#B88B58] mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: EXECUTIVE BRIEFING */}
      {activeTab === 'executive' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#9AA5B8]">
              Daily status review covering leads, follow-ups, quotations, confirmed orders, and urgent gaps.
            </p>
            <button
              type="button"
              onClick={() => void runExecutive()}
              disabled={loading}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              <span>{briefing ? 'Refresh briefing' : 'Generate daily briefing'}</span>
            </button>
          </div>

          {!briefing ? (
            <div className="bento-card p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F3EDE0]">No briefing generated in this session yet</p>
              <p className="text-xs text-[#9AA5B8]">
                Click “Generate daily briefing” to analyze live GAVALTER records with Gemini.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Snapshot row */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                {[
                  { label: 'Outstanding Leads', value: String(briefing.statusSnapshot.outstandingLeads) },
                  { label: 'Follow-ups Due', value: String(briefing.statusSnapshot.followUpsDueOrOverdue) },
                  { label: 'Quoted Leads', value: String(briefing.statusSnapshot.quotedLeads) },
                  { label: 'Confirmed Orders', value: String(briefing.statusSnapshot.confirmedOrders) },
                  { label: 'Recorded Sales', value: formatUgx(briefing.statusSnapshot.salesUgx) },
                ].map((stat) => (
                  <div key={stat.label} className="bento-card p-4">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-[#9AA5B8]">
                      {stat.label}
                    </p>
                    <p className="mt-2 font-display text-xl font-bold text-[#F3EDE0] tabular-nums">
                      {stat.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="bento-card p-6 lg:col-span-2 space-y-4">
                  <div className="space-y-1">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-[#2E8BFF]">
                      {new Date(briefing.meta.generatedAt).toLocaleString()}
                    </p>
                    <h3 className="font-display text-xl font-bold text-[#F3EDE0]">{briefing.headline}</h3>
                  </div>
                  <p className="text-sm leading-relaxed text-[#C7D0DE] whitespace-pre-wrap">
                    {briefing.briefing}
                  </p>
                  {briefing.urgentIssues.length > 0 && (
                    <div className="border-t border-[#1E283A] pt-4 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#B88B58]">
                        Urgent Issues
                      </p>
                      <ul className="space-y-2 text-xs text-[#E7C9A4]">
                        {briefing.urgentIssues.map((issue, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[#B88B58]" />
                            <span>{issue}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="bento-card p-6 space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#2E8BFF]">
                    Top Priorities Today
                  </p>
                  {briefing.topPriorities.length === 0 ? (
                    <p className="text-xs text-[#9AA5B8]">No priority actions returned.</p>
                  ) : (
                    <div className="space-y-4">
                      {briefing.topPriorities.map((item) => (
                        <div key={item.rank} className="space-y-1 border-b border-[#1E283A] pb-3 last:border-b-0 last:pb-0">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono text-xs font-semibold text-[#B88B58] tabular-nums">
                              0{item.rank}
                            </span>
                            <p className="text-sm font-semibold text-[#F3EDE0]">{item.priority}</p>
                          </div>
                          <p className="pl-6 text-xs leading-relaxed text-[#9AA5B8]">{item.why}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LEAD INTELLIGENCE */}
      {activeTab === 'leads' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#9AA5B8]">
              Analyzes {leads.length} authorized lead record{leads.length === 1 ? '' : 's'} to rank buying intent and next follow-ups.
            </p>
            <button
              type="button"
              onClick={() => void runLeads()}
              disabled={loading}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
              <span>{leadIntel ? 'Re-analyze leads' : 'Analyze leads'}</span>
            </button>
          </div>

          {!leadIntel ? (
            <div className="bento-card p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F3EDE0]">Ready to prioritize prospects</p>
              <p className="text-xs text-[#9AA5B8]">
                Click “Analyze leads” to classify prospects as High Potential, Interested, Cold, or Unresponsive.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'High Potential', value: leadIntel.segments.highPotential, accent: 'text-[#2E8BFF]' },
                  { label: 'Interested', value: leadIntel.segments.interested, accent: 'text-[#F3EDE0]' },
                  { label: 'Cold', value: leadIntel.segments.cold, accent: 'text-[#9AA5B8]' },
                  { label: 'Unresponsive', value: leadIntel.segments.unresponsive, accent: 'text-[#B88B58]' },
                ].map((seg) => (
                  <div key={seg.label} className="bento-card p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">{seg.label}</p>
                    <p className={`mt-2 font-display text-2xl font-bold tabular-nums ${seg.accent}`}>
                      {seg.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="bento-card p-6 space-y-4">
                <p className="text-sm leading-relaxed text-[#C7D0DE]">{leadIntel.summary}</p>
                {leadIntel.emptyNotice ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1E283A] pt-4">
                    <p className="text-xs text-[#9AA5B8]">
                      Add or import real prospects in Leads CRM so AI can rank them.
                    </p>
                    <button
                      type="button"
                      onClick={onGoToLeads}
                      className="inline-flex min-h-[36px] items-center rounded-xl border border-[#233046] bg-[#161D2B] px-3.5 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                    >
                      Go to Leads CRM
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-[#1E283A] border-t border-[#1E283A]">
                    {leadIntel.rankedLeads.map((item) => (
                      <div key={`${item.priorityRank}-${item.companyName}`} className="py-4 space-y-2">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-2.5">
                            <span className="font-mono text-xs text-[#B88B58] tabular-nums">
                              #{item.priorityRank}
                            </span>
                            <h4 className="font-display text-sm font-bold text-[#F3EDE0]">
                              {item.companyName}
                            </h4>
                            <span className={`text-xs font-semibold ${TEMP_COLORS[item.temperature]}`}>
                              {TEMP_LABELS[item.temperature]}
                            </span>
                            <span className="text-xs text-[#6D7A90]">· {item.stage}</span>
                          </div>
                          {item.suggestedFollowUpDate && (
                            <span className="font-mono text-[11px] text-[#9AA5B8]">
                              Follow up: {item.suggestedFollowUpDate}
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-relaxed text-[#C7D0DE]">{item.reasoning}</p>
                        {item.buyingSignals.length > 0 && (
                          <p className="text-[11px] text-[#9AA5B8]">
                            Signals: {item.buyingSignals.join(' · ')}
                          </p>
                        )}
                        <p className="text-xs font-medium text-[#2E8BFF]">
                          Next step: {item.recommendedNextAction}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SALES INTELLIGENCE */}
      {activeTab === 'sales' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <div className="bento-card p-6 lg:col-span-2 space-y-4">
            <h3 className="font-display text-base font-bold text-[#F3EDE0]">Draft & Strategy Setup</h3>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#9AA5B8]">Mode</label>
              <select
                value={salesChannel}
                onChange={(e) => setSalesChannel(e.target.value as SalesChannel)}
                className="w-full min-h-[42px] rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 text-sm text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
              >
                <option value="whatsapp">WhatsApp Message Draft</option>
                <option value="email">B2B Email Draft</option>
                <option value="objection_handling">Price Objection & Rejection</option>
                <option value="conversion_analysis">Conversion Bottleneck Analysis</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#9AA5B8]">
                Target prospect (optional)
              </label>
              <select
                value={targetLeadName}
                onChange={(e) => setTargetLeadName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 text-sm text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
              >
                <option value="">General Uganda industrial prospect</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.companyName}>
                    {l.companyName} {l.industry ? `(${l.industry})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#9AA5B8]">
                Specific context or objection
              </label>
              <textarea
                rows={4}
                value={salesPrompt}
                onChange={(e) => setSalesPrompt(e.target.value)}
                placeholder="e.g. Prospect asked why they shouldn't keep stamping batch dates manually, or wants cheaper ink cartridges..."
                className="w-full resize-none rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#6D7A90] focus:border-[#2E8BFF] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => void runSales()}
              disabled={loading}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquare className="h-4 w-4" />}
              <span>{loading ? 'Drafting...' : 'Generate sales output'}</span>
            </button>

            <p className="flex items-center gap-1.5 text-[11px] text-[#9AA5B8]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#2E8BFF] shrink-0" />
              <span>Draft-only: review and send manually. Automatic sending is disabled.</span>
            </p>
          </div>

          <div className="bento-card p-6 lg:col-span-3 space-y-5">
            {!salesIntel ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center space-y-2">
                <p className="text-sm font-semibold text-[#F3EDE0]">No draft generated yet</p>
                <p className="max-w-sm text-xs text-[#9AA5B8]">
                  Choose a channel or objection mode on the left to produce a tailored draft grounded in real GAVALTER records.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-4 border-b border-[#1E283A] pb-3">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-[#B88B58]">
                      {salesIntel.channel.replace('_', ' ')} · {salesIntel.targetLeadName}
                    </p>
                    {salesIntel.subject && (
                      <h4 className="mt-1 font-display text-sm font-bold text-[#F3EDE0]">
                        Subject: {salesIntel.subject}
                      </h4>
                    )}
                  </div>
                  {salesIntel.draftMessage && (
                    <button
                      type="button"
                      onClick={() => void copyDraft(salesIntel.draftMessage)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#233046] bg-[#161D2B] px-3 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                    >
                      {copiedDraft ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#2E8BFF]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy draft</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {salesIntel.draftMessage && (
                  <pre className="whitespace-pre-wrap rounded-xl border border-[#1E283A] bg-[#0A0D12] p-4 font-sans text-sm leading-relaxed text-[#F3EDE0]">
                    {salesIntel.draftMessage}
                  </pre>
                )}

                {salesIntel.objectionResponses.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#2E8BFF]">
                      Objection Handling
                    </p>
                    {salesIntel.objectionResponses.map((obj, idx) => (
                      <div key={idx} className="rounded-xl border border-[#1E283A] bg-[#0A0D12] p-3.5 space-y-1">
                        <p className="text-xs font-semibold text-[#B88B58]">“{obj.objection}”</p>
                        <p className="text-xs leading-relaxed text-[#C7D0DE]">{obj.response}</p>
                      </div>
                    ))}
                  </div>
                )}

                {salesIntel.followUpStrategy.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#2E8BFF]">
                      Follow-Up Strategy
                    </p>
                    <ul className="space-y-1.5 text-xs text-[#C7D0DE]">
                      {salesIntel.followUpStrategy.map((s, idx) => (
                        <li key={idx} className="flex gap-2">
                          <span className="text-[#2E8BFF]">·</span>
                          <span>{s}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {salesIntel.conversionInsights.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#B88B58]">
                      Conversion Insights
                    </p>
                    <ul className="space-y-1.5 text-xs text-[#C7D0DE]">
                      {salesIntel.conversionInsights.map((ins, idx) => (
                        <li key={idx} className="flex gap-2">
                          <span className="text-[#B88B58]">·</span>
                          <span>{ins}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: FINANCIAL INTELLIGENCE */}
      {activeTab === 'financial' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#9AA5B8]">
              Landed cost, gross profit, and margin % are computed deterministically on the server before Gemini adds executive commentary.
            </p>
            <button
              type="button"
              onClick={() => void runFinancial()}
              disabled={loading}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
              <span>{financialIntel ? 'Recalculate financials' : 'Run financial analysis'}</span>
            </button>
          </div>

          {!financialIntel ? (
            <div className="bento-card p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F3EDE0]">Financial breakdown ready</p>
              <p className="text-xs text-[#9AA5B8]">
                Click “Run financial analysis” to compute exact landed costs, gross margins, and identify missing pricing inputs.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Recorded Sales', value: formatUgx(financialIntel.deterministic.totalSalesUgx) },
                  { label: 'Confirmed Orders', value: String(financialIntel.deterministic.confirmedOrdersCount) },
                  { label: 'Active Pipeline', value: formatUgx(financialIntel.deterministic.pipelineValueUgx) },
                  { label: 'Quoted Value', value: formatUgx(financialIntel.deterministic.quotedValueUgx) },
                ].map((m) => (
                  <div key={m.label} className="bento-card p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">{m.label}</p>
                    <p className="mt-2 font-display text-xl font-bold text-[#F3EDE0] tabular-nums">
                      {m.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Deterministic Product Margin Table */}
              <div className="bento-card overflow-hidden">
                <div className="border-b border-[#1E283A] px-6 py-4">
                  <h3 className="font-display text-sm font-bold text-[#F3EDE0]">
                    Product Cost & Gross Margin Table (Server Calculated)
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-xs">
                    <thead className="border-b border-[#1E283A] bg-[#0D1119] text-[#9AA5B8]">
                      <tr>
                        <th className="px-6 py-3 font-semibold">Product</th>
                        <th className="px-4 py-3 font-semibold text-right">Unit Price</th>
                        <th className="px-4 py-3 font-semibold text-right">Supplier Cost</th>
                        <th className="px-4 py-3 font-semibold text-right">Delivery</th>
                        <th className="px-4 py-3 font-semibold text-right">Landed Cost</th>
                        <th className="px-4 py-3 font-semibold text-right">Gross Profit</th>
                        <th className="px-6 py-3 font-semibold text-right">Margin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E283A]">
                      {financialIntel.deterministic.products.map((p) => (
                        <tr key={p.sku} className="hover:bg-[#161D2B]/60">
                          <td className="px-6 py-3.5">
                            <p className="font-semibold text-[#F3EDE0]">{p.name}</p>
                            <p className="text-[11px] text-[#6D7A90] font-mono">
                              {p.sku} · Supplier: {p.supplierVerification}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-[#F3EDE0]">
                            {p.unitPriceUgx > 0 ? formatUgx(p.unitPriceUgx) : 'Not set'}
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-[#C7D0DE]">
                            {p.supplierCostUgx > 0 ? formatUgx(p.supplierCostUgx) : 'Not set'}
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-[#C7D0DE]">
                            {p.deliveryCostUgx > 0 ? formatUgx(p.deliveryCostUgx) : 'Not set'}
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-[#F3EDE0]">
                            {formatUgx(p.landedCostUgx)}
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-[#2E8BFF]">
                            {p.pricingComplete ? formatUgx(p.grossProfitUgx) : '—'}
                          </td>
                          <td className="px-6 py-3.5 text-right tabular-nums font-semibold text-[#B88B58]">
                            {p.grossMarginPct !== null && p.pricingComplete ? `${p.grossMarginPct}%` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="bento-card p-6 lg:col-span-2 space-y-4">
                  <h4 className="font-display text-sm font-bold text-[#F3EDE0]">Executive Commentary</h4>
                  <p className="text-sm leading-relaxed text-[#C7D0DE]">{financialIntel.aiSummary}</p>
                  {financialIntel.keyFindings.length > 0 && (
                    <ul className="space-y-1.5 border-t border-[#1E283A] pt-3 text-xs text-[#C7D0DE]">
                      {financialIntel.keyFindings.map((f, idx) => (
                        <li key={idx} className="flex gap-2">
                          <span className="text-[#2E8BFF]">·</span>
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bento-card p-6 space-y-4">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#B88B58]">
                      Data Gaps
                    </p>
                    <ul className="space-y-1.5 text-xs text-[#E7C9A4]">
                      {financialIntel.dataGaps.map((g, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#B88B58] mt-0.5" />
                          <span>{g}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {financialIntel.recommendations.length > 0 && (
                    <div className="space-y-2 border-t border-[#1E283A] pt-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#2E8BFF]">
                        Next Steps
                      </p>
                      <ul className="space-y-1.5 text-xs text-[#C7D0DE]">
                        {financialIntel.recommendations.map((r, idx) => (
                          <li key={idx} className="flex gap-2">
                            <span className="text-[#2E8BFF]">·</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
