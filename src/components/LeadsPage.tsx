import { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Upload,
  Download,
  CopyCheck,
  Users,
  X,
  ChevronRight,
} from 'lucide-react';
import type { DuplicatePreviewResult, Lead, LeadStage } from '../types';
import { LEAD_STAGES, STAGE_META, formatShortDate, formatUgx } from '../lib/format';
import { downloadLeadsCsv } from '../lib/csv';
import { api } from '../lib/api';

interface LeadsPageProps {
  leads: Lead[];
  loading: boolean;
  error: string | null;
  selectedLeadId: string | null;
  onSelectLead: (leadId: string | null) => void;
  onOpenAddLead: () => void;
  onOpenImportCsv: () => void;
  onRefresh: () => Promise<void>;
}

export function LeadsPage({
  leads,
  loading,
  error,
  selectedLeadId,
  onSelectLead,
  onOpenAddLead,
  onOpenImportCsv,
  onRefresh,
}: LeadsPageProps) {
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | LeadStage>('all');
  const [dupModalOpen, setDupModalOpen] = useState(false);
  const [dupPreview, setDupPreview] = useState<DuplicatePreviewResult | null>(null);
  const [checkingDups, setCheckingDups] = useState(false);
  const [deduping, setDeduping] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (stageFilter !== 'all' && l.stage !== stageFilter) return false;
      if (!q) return true;
      return (
        l.companyName.toLowerCase().includes(q) ||
        l.contactName.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        l.location.toLowerCase().includes(q) ||
        l.industry.toLowerCase().includes(q)
      );
    });
  }, [leads, search, stageFilter]);

  const handleCheckDuplicates = async () => {
    setCheckingDups(true);
    setStatusMessage(null);
    try {
      const preview = await api.previewDuplicates();
      setDupPreview(preview);
      setDupModalOpen(true);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not scan duplicates.');
    } finally {
      setCheckingDups(false);
    }
  };

  const handleMergeDuplicates = async () => {
    setDeduping(true);
    try {
      const res = await api.deduplicateLeads();
      setDupModalOpen(false);
      setStatusMessage(
        res.removedCount > 0
          ? `Merged ${res.mergedGroups} duplicate group${res.mergedGroups === 1 ? '' : 's'} and removed ${res.removedCount} duplicate${res.removedCount === 1 ? '' : 's'}.`
          : 'No duplicates needed removal.'
      );
      await onRefresh();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not remove duplicates.');
    } finally {
      setDeduping(false);
    }
  };

  if (loading && leads.length === 0) {
    return (
      <div className="space-y-4">
        <div className="bento-card h-20 animate-pulse" />
        <div className="bento-card h-80 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bento-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6D7A90]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company, contact, phone, location..."
              className="w-full min-h-[42px] rounded-xl border border-[#1E283A] bg-[#0A0D12] py-2 pl-10 pr-4 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenImportCsv}
              className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-[#233046] bg-[#161D2B] px-3.5 py-2 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import CSV</span>
            </button>
            <button
              type="button"
              disabled={leads.length < 2 || checkingDups}
              onClick={() => void handleCheckDuplicates()}
              className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-[#233046] bg-[#161D2B] px-3.5 py-2 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 disabled:opacity-40"
            >
              <CopyCheck className="h-3.5 w-3.5" />
              <span>{checkingDups ? 'Scanning...' : 'Remove duplicates'}</span>
            </button>
            <button
              type="button"
              disabled={leads.length === 0}
              onClick={() => downloadLeadsCsv(filteredLeads)}
              className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-[#233046] bg-[#161D2B] px-3.5 py-2 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={onOpenAddLead}
              className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add lead</span>
            </button>
          </div>
        </div>

        {/* Interactive Stage Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setStageFilter('all')}
            className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              stageFilter === 'all'
                ? 'bg-[#2E8BFF] text-[#07101E]'
                : 'text-[#9AA5B8] hover:bg-[#161D2B] hover:text-[#F3EDE0]'
            }`}
          >
            All ({leads.length})
          </button>
          {LEAD_STAGES.map((stage) => {
            const count = leads.filter((l) => l.stage === stage).length;
            const active = stageFilter === stage;
            return (
              <button
                key={stage}
                type="button"
                onClick={() => setStageFilter(stage)}
                className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#2E8BFF] text-[#07101E]'
                    : 'text-[#9AA5B8] hover:bg-[#161D2B] hover:text-[#F3EDE0]'
                }`}
              >
                {STAGE_META[stage].label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-[#233046] bg-[#111620] px-4 py-3 text-xs font-medium text-[#F3EDE0]">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[#9AA5B8] hover:text-[#F3EDE0]"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="bento-card p-6 text-sm text-[#E7C9A4] border-[#B88B58]/50">{error}</div>
      )}

      {leads.length === 0 ? (
        <div className="bento-card px-6 py-16 text-center">
          <Users className="mx-auto h-10 w-10 text-[#5C6980]" />
          <h3 className="mt-4 font-display text-lg font-bold text-[#F3EDE0]">
            Your CRM is ready for its first leads
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#9AA5B8]">
            Add small manufacturers manually or import a CSV spreadsheet. Duplicate phone numbers, emails, and company names can be cleaned up in one click.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenAddLead}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-5 py-2.5 text-sm font-bold text-[#07101E] hover:bg-[#4C9DFF]"
            >
              <Plus className="h-4 w-4" />
              <span>Add first lead</span>
            </button>
            <button
              type="button"
              onClick={onOpenImportCsv}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#233046] bg-[#161D2B] px-5 py-2.5 text-sm font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
            >
              <Upload className="h-4 w-4" />
              <span>Import CSV</span>
            </button>
          </div>
        </div>
      ) : filteredLeads.length === 0 ? (
        <div className="bento-card px-6 py-12 text-center">
          <p className="font-display text-sm font-bold text-[#F3EDE0]">No leads match your filter</p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStageFilter('all');
            }}
            className="mt-3 text-xs font-semibold text-[#2E8BFF] hover:underline"
          >
            Clear search &amp; filters
          </button>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bento-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E283A] bg-[#0D1119] text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
                  <th className="py-3.5 pl-6 pr-3">Company</th>
                  <th className="py-3.5 px-3">Contact</th>
                  <th className="py-3.5 px-3">Stage</th>
                  <th className="py-3.5 px-3">Location</th>
                  <th className="py-3.5 px-3">Follow-up</th>
                  <th className="py-3.5 pl-3 pr-6 text-right">Est. value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E283A] text-sm">
                {filteredLeads.map((lead) => {
                  const selected = selectedLeadId === lead.id;
                  return (
                    <tr
                      key={lead.id}
                      onClick={() => onSelectLead(lead.id)}
                      className={`cursor-pointer transition-colors hover:bg-[#161D2B] ${
                        selected ? 'bg-[#161D2B]' : ''
                      }`}
                    >
                      <td className="py-3.5 pl-6 pr-3">
                        <div className="font-semibold text-[#F3EDE0]">{lead.companyName}</div>
                        <div className="text-xs text-[#9AA5B8]">
                          {lead.industry || lead.productInterest}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="text-[#C7D0DE]">{lead.contactName || '—'}</div>
                        <div className="font-mono text-xs text-[#6D7A90] tabular-nums">
                          {lead.phone || lead.email || '—'}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <span className={`text-xs font-semibold ${STAGE_META[lead.stage].colorClass}`}>
                          {STAGE_META[lead.stage].label}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-xs text-[#9AA5B8]">
                        {lead.location || '—'}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-[#9AA5B8] tabular-nums">
                        {formatShortDate(lead.nextFollowUpAt)}
                      </td>
                      <td className="py-3.5 pl-3 pr-6 text-right font-mono text-xs font-semibold text-[#F3EDE0] tabular-nums">
                        {lead.estimatedValueUgx > 0 ? formatUgx(lead.estimatedValueUgx) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden space-y-2.5">
            {filteredLeads.map((lead) => (
              <button
                key={lead.id}
                type="button"
                onClick={() => onSelectLead(lead.id)}
                className="bento-card flex w-full items-center justify-between gap-3 p-4 text-left active:scale-[0.99] transition-transform"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-display text-sm font-bold text-[#F3EDE0] truncate">
                    {lead.companyName}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#9AA5B8]">
                    <span className={`font-semibold ${STAGE_META[lead.stage].colorClass}`}>
                      {STAGE_META[lead.stage].label}
                    </span>
                    {lead.contactName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{lead.contactName}</span>
                      </>
                    )}
                    {lead.location && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{lead.location}</span>
                      </>
                    )}
                  </div>
                  {lead.estimatedValueUgx > 0 && (
                    <div className="mt-1 font-mono text-xs font-semibold text-[#F3EDE0] tabular-nums">
                      {formatUgx(lead.estimatedValueUgx)}
                    </div>
                  )}
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[#6D7A90]" />
              </button>
            ))}
          </div>
        </>
      )}

      {/* Duplicate Cleanup Confirmation Modal */}
      {dupModalOpen && dupPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dup-title"
          onClick={() => setDupModalOpen(false)}
        >
          <div
            className="bento-card w-full max-w-lg max-h-[85vh] overflow-y-auto p-6 text-[#F3EDE0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="dup-title" className="font-display text-lg font-bold">
                  Duplicate check
                </h3>
                <p className="mt-0.5 text-xs text-[#9AA5B8]">
                  {dupPreview.duplicateCount === 0
                    ? 'Your leads list has no duplicate phone numbers, emails, or company records.'
                    : `Found ${dupPreview.duplicateCount} duplicate record${dupPreview.duplicateCount === 1 ? '' : 's'} across ${dupPreview.groups} group${dupPreview.groups === 1 ? '' : 's'}. Notes and call logs will be merged safely into the most complete record.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDupModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {dupPreview.pairs.length > 0 && (
              <ul className="mt-5 divide-y divide-[#1E283A]">
                {dupPreview.pairs.map((pair) => (
                  <li key={pair.key} className="py-3 text-sm">
                    <div className="font-semibold text-[#F3EDE0]">Keep: {pair.keepCompany}</div>
                    <div className="mt-0.5 text-xs text-[#9AA5B8]">
                      Merge &amp; remove: {pair.removeCompanies.join(', ')}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-[#2E8BFF]">{pair.reason}</div>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDupModalOpen(false)}
                className="min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold text-[#9AA5B8] hover:bg-[#161D2B]"
              >
                {dupPreview.duplicateCount === 0 ? 'Done' : 'Cancel'}
              </button>
              {dupPreview.duplicateCount > 0 && (
                <button
                  type="button"
                  disabled={deduping}
                  onClick={() => void handleMergeDuplicates()}
                  className="min-h-[40px] rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
                >
                  {deduping ? 'Merging...' : `Merge & remove ${dupPreview.duplicateCount}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
