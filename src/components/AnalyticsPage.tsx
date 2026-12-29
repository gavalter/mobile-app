import { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from 'recharts';
import { RefreshCw, AlertTriangle, Download } from 'lucide-react';
import { api } from '../lib/api';
import { formatUgx, STAGE_META } from '../lib/format';
import type { AnalyticsSummary } from '../types';

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAnalytics();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const exportReportCsv = () => {
    if (!data) return;
    const rows = [
      ['Metric', 'Value'],
      ['Total Leads', String(data.totalLeads)],
      ['Active Leads', String(data.activeLeads)],
      ['Won Leads', String(data.wonLeads)],
      ['Lost Leads', String(data.lostLeads)],
      ['Conversion Rate (%)', String(data.conversionRatePct)],
      ['Pipeline Value (UGX)', String(data.pipelineValueUgx)],
      ['Quoted Value (UGX)', String(data.quotedValueUgx)],
      ['Confirmed Orders', String(data.confirmedOrdersCount)],
      ['Confirmed Revenue (UGX)', String(data.confirmedRevenueUgx)],
      ['Total Collected (UGX)', String(data.totalCollectedUgx)],
      ['Outstanding Balance (UGX)', String(data.outstandingBalanceUgx)],
      ['Pending Approvals', String(data.pendingApprovalsCount)],
    ];
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gavalter-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="bento-card h-28 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bento-card h-28 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bento-card p-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
            Live Reports &amp; KPIs
          </p>
          <h2 className="font-display text-2xl font-bold text-[#F3EDE0]">Sales &amp; operations analytics</h2>
          <p className="text-xs text-[#9AA5B8]">
            Computed strictly from real workspace records. Shows zero values when no transactions are recorded.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#233046] bg-[#161D2B] px-3.5 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={exportReportCsv}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#B88B58]/50 bg-[#1B1712] px-4 py-3 text-xs text-[#E7C9A4]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#B88B58]" />
          <span>{error}</span>
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bento-card p-5">
              <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Confirmed Revenue</p>
              <p className="mt-2 font-display text-xl font-bold text-[#F3EDE0] tabular-nums">
                {formatUgx(data.confirmedRevenueUgx)}
              </p>
              <p className="mt-1 text-xs text-[#6D7A90]">{data.confirmedOrdersCount} confirmed orders</p>
            </div>
            <div className="bento-card p-5">
              <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Outstanding Balance</p>
              <p className="mt-2 font-display text-xl font-bold text-[#B88B58] tabular-nums">
                {formatUgx(data.outstandingBalanceUgx)}
              </p>
              <p className="mt-1 text-xs text-[#6D7A90]">Collected: {formatUgx(data.totalCollectedUgx)}</p>
            </div>
            <div className="bento-card p-5">
              <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Active Pipeline</p>
              <p className="mt-2 font-display text-xl font-bold text-[#2E8BFF] tabular-nums">
                {formatUgx(data.pipelineValueUgx)}
              </p>
              <p className="mt-1 text-xs text-[#6D7A90]">{data.activeLeads} open leads</p>
            </div>
            <div className="bento-card p-5">
              <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Win Rate (Closed)</p>
              <p className="mt-2 font-display text-xl font-bold text-[#F3EDE0] tabular-nums">
                {data.conversionRatePct}%
              </p>
              <p className="mt-1 text-xs text-[#6D7A90]">
                {data.wonLeads} won · {data.lostLeads} lost
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="bento-card p-6 lg:col-span-7 space-y-4">
              <h3 className="font-display text-base font-bold text-[#F3EDE0]">Conversion Funnel</h3>
              {data.totalLeads === 0 ? (
                <div className="flex h-60 items-center justify-center rounded-xl border border-[#1E283A] bg-[#0A0D12] text-xs text-[#9AA5B8]">
                  No leads recorded yet — funnel populates automatically from CRM activity.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.stageCounts} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#9AA5B8', fontSize: 12 }} />
                      <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#9AA5B8', fontSize: 12 }} />
                      <Tooltip
                        cursor={{ fill: '#161D2B' }}
                        contentStyle={{
                          backgroundColor: '#0A0D12',
                          border: '1px solid #233046',
                          borderRadius: '10px',
                          color: '#F3EDE0',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="count" radius={[8, 8, 2, 2]} maxBarSize={44}>
                        {data.stageCounts.map((s) => (
                          <Cell key={s.stage} fill={STAGE_META[s.stage].chartColor} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bento-card p-6 lg:col-span-5 space-y-4">
              <h3 className="font-display text-base font-bold text-[#F3EDE0]">Lead Sources</h3>
              {data.sourceBreakdown.length === 0 ? (
                <div className="flex h-60 items-center justify-center rounded-xl border border-[#1E283A] bg-[#0A0D12] text-xs text-[#9AA5B8]">
                  No lead source records yet.
                </div>
              ) : (
                <ul className="divide-y divide-[#1E283A] text-xs">
                  {data.sourceBreakdown.map((s) => (
                    <li key={s.source} className="py-3 flex items-center justify-between gap-3">
                      <span className="font-medium text-[#F3EDE0]">{s.source}</span>
                      <span className="font-mono text-[#9AA5B8] tabular-nums">
                        {s.count} · {formatUgx(s.valueUgx)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bento-card p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-[#F3EDE0]">Fulfillment Breakdown</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {data.deliveryStatusBreakdown.map((d) => (
                  <div key={d.status} className="rounded-xl border border-[#1E283A] bg-[#0A0D12] p-3.5">
                    <p className="text-[11px] text-[#9AA5B8]">{d.label}</p>
                    <p className="mt-1 font-display text-xl font-bold text-[#F3EDE0] tabular-nums">{d.count}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="bento-card p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-[#F3EDE0]">Catalog Readiness</h3>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#1E283A] bg-[#0A0D12] p-3.5">
                  <p className="text-[11px] text-[#9AA5B8]">Total SKUs</p>
                  <p className="mt-1 font-display text-xl font-bold text-[#F3EDE0] tabular-nums">
                    {data.productReadiness.totalProducts}
                  </p>
                </div>
                <div className="rounded-xl border border-[#1E283A] bg-[#0A0D12] p-3.5">
                  <p className="text-[11px] text-[#9AA5B8]">Priced</p>
                  <p className="mt-1 font-display text-xl font-bold text-[#2E8BFF] tabular-nums">
                    {data.productReadiness.pricedProducts}
                  </p>
                </div>
                <div className="rounded-xl border border-[#1E283A] bg-[#0A0D12] p-3.5">
                  <p className="text-[11px] text-[#9AA5B8]">Verified Supp.</p>
                  <p className="mt-1 font-display text-xl font-bold text-[#B88B58] tabular-nums">
                    {data.productReadiness.verifiedSuppliers}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
