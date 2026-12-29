import { useState, type FormEvent } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from 'recharts';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Edit3,
  Package,
  Plus,
  Users,
  X,
} from 'lucide-react';
import type { AuthUser, OverviewSummary, Product, SupplierVerificationStatus } from '../types';
import { CountUp } from './CountUp';
import { formatRelativeTime, formatShortDate, formatUgx, greetingForNow, STAGE_META } from '../lib/format';
import { api } from '../lib/api';

interface OverviewPageProps {
  user: AuthUser;
  overview: OverviewSummary | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onOpenLeads: (openLeadId?: string) => void;
  onOpenAddLead: () => void;
  onOpenImportCsv: () => void;
}

export function OverviewPage({
  user,
  overview,
  loading,
  error,
  onRefresh,
  onOpenLeads,
  onOpenAddLead,
  onOpenImportCsv,
}: OverviewPageProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [unitPrice, setUnitPrice] = useState('0');
  const [supplierCost, setSupplierCost] = useState('0');
  const [deliveryCost, setDeliveryCost] = useState('0');
  const [supplierName, setSupplierName] = useState('');
  const [verification, setVerification] = useState<SupplierVerificationStatus>('unverified');
  const [savingProduct, setSavingProduct] = useState(false);
  const [productError, setProductError] = useState<string | null>(null);

  const openEditProduct = (product: Product) => {
    setEditingProduct(product);
    setUnitPrice(String(product.unitPriceUgx));
    setSupplierCost(String(product.supplierCostUgx));
    setDeliveryCost(String(product.deliveryCostUgx));
    setSupplierName(product.supplierName || '');
    setVerification(product.supplierVerification);
    setProductError(null);
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setSavingProduct(true);
    setProductError(null);
    try {
      await api.updateProduct(editingProduct.id, {
        unitPriceUgx: Number(unitPrice) || 0,
        supplierCostUgx: Number(supplierCost) || 0,
        deliveryCostUgx: Number(deliveryCost) || 0,
        supplierName: supplierName.trim(),
        supplierVerification: verification,
      });
      setEditingProduct(null);
      await onRefresh();
    } catch (err) {
      setProductError(err instanceof Error ? err.message : 'Failed to save pricing.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleToggleFollowUp = async (leadId: string, logId?: string) => {
    if (!logId) {
      onOpenLeads(leadId);
      return;
    }
    try {
      await api.toggleFollowUp(leadId, logId, true);
      await onRefresh();
    } catch {
      onOpenLeads(leadId);
    }
  };

  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <div className="bento-card h-52 animate-pulse" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bento-card h-32 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="bento-card h-80 animate-pulse lg:col-span-7" />
          <div className="bento-card h-80 animate-pulse lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bento-card p-8 text-center">
        <h2 className="font-display text-lg font-bold text-[#F3EDE0]">Could not load Overview</h2>
        <p className="mt-2 text-sm text-[#9AA5B8]">{error}</p>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#2E8BFF] px-5 py-2.5 text-sm font-bold text-[#07101E] hover:bg-[#4C9DFF]"
        >
          Retry
        </button>
      </div>
    );
  }

  const data = overview!;
  const leadProduct = data.products.find((p) => p.isLeadProduct) || data.products[0];
  const profitPerUnit = leadProduct
    ? leadProduct.unitPriceUgx - leadProduct.supplierCostUgx - leadProduct.deliveryCostUgx
    : 0;
  const firstName = user.name.split(' ')[0] || user.name;
  const hasLeads = data.totalLeadsCount > 0;

  return (
    <div className="space-y-6">
      {/* Welcome Banner Card */}
      <section className="relative overflow-hidden rounded-[1.5rem] border border-[#1E283A] bg-[#0E131D] text-[#F3EDE0] shadow-[0_18px_48px_-24px_rgba(0,0,0,0.8)]">
        <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
          <div className="relative z-10 flex flex-col justify-between gap-6 p-6 sm:p-8 lg:col-span-7 lg:p-9">
            <div className="space-y-2.5">
              <div className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
                GAVALTER Industrial Supplies · Pre-revenue workspace
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F3EDE0]">
                {greetingForNow()}, {firstName}.
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-[#9AA5B8]">
                Focus this week on building your Uganda manufacturer prospect list and confirming unit pricing for the handheld batch printer.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenAddLead}
                className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#2E8BFF] px-5 py-2.5 text-sm font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF]"
              >
                <Plus className="h-4 w-4" />
                <span>Add lead</span>
              </button>
              <button
                type="button"
                onClick={onOpenImportCsv}
                className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-[#233046] bg-[#161D2B] px-5 py-2.5 text-sm font-semibold text-[#F3EDE0] transition-colors hover:border-[#2E8BFF]/60"
              >
                <span>Import CSV</span>
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative min-h-[180px] overflow-hidden lg:col-span-5 lg:min-h-full">
            {!heroImgFailed ? (
              <img
                src="/src/assets/images/hero_printer_banner_1798561676021.jpg"
                alt="Handheld inkjet batch printer coding a cardboard packaging box"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="h-full w-full object-cover object-right opacity-75"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-br from-[#131C2D] to-[#0A0D12]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#0E131D] via-[#0E131D]/55 to-transparent lg:block hidden" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0E131D]/80 to-transparent lg:hidden" />
          </div>
        </div>
      </section>

      {/* 4-Column KPI Row */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="bento-card p-6 flex flex-col justify-between gap-3">
          <span className="text-xs font-medium text-[#9AA5B8]">Confirmed sales</span>
          <div className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#F3EDE0] tabular-nums">
            <CountUp value={data.totalSalesUgx} prefix="UGX " />
          </div>
          <span className="text-xs text-[#6D7A90]">
            {data.ordersCount === 0 ? 'Pre-revenue · 0 orders' : `${data.ordersCount} orders`}
          </span>
        </div>

        <div className="bento-card p-6 flex flex-col justify-between gap-3">
          <span className="text-xs font-medium text-[#9AA5B8]">Active pipeline</span>
          <div className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#F3EDE0] tabular-nums">
            <CountUp value={data.pipelineValueUgx} prefix="UGX " />
          </div>
          <span className="text-xs text-[#6D7A90]">
            {data.activeLeadsCount} open {data.activeLeadsCount === 1 ? 'lead' : 'leads'}
          </span>
        </div>

        <div className="bento-card p-6 flex flex-col justify-between gap-3">
          <span className="text-xs font-medium text-[#9AA5B8]">Follow-ups due today</span>
          <div className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#F3EDE0] tabular-nums">
            <CountUp value={data.dueTodayCount + data.overdueCount} />
          </div>
          <span className="text-xs text-[#B88B58]">
            {data.overdueCount > 0 ? `${data.overdueCount} overdue · ${data.dueTodayCount} today` : 'No overdue tasks'}
          </span>
        </div>

        <div className="bento-card p-6 flex flex-col justify-between gap-3">
          <span className="text-xs font-medium text-[#9AA5B8]">Total leads</span>
          <div className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#F3EDE0] tabular-nums">
            <CountUp value={data.totalLeadsCount} />
          </div>
          <button
            type="button"
            onClick={() => onOpenLeads()}
            className="inline-flex items-center gap-1 text-left text-xs font-semibold text-[#2E8BFF] hover:underline"
          >
            <span>Open CRM</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Main Content Grid */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Pipeline Chart */}
        <div className="bento-card p-6 lg:col-span-7 flex flex-col">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#F3EDE0]">Pipeline by stage</h3>
              <p className="mt-0.5 text-xs text-[#9AA5B8]">
                Live lead counts across your sales stages
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenLeads()}
              className="text-xs font-semibold text-[#2E8BFF] hover:underline whitespace-nowrap shrink-0"
            >
              View leads
            </button>
          </div>

          {!hasLeads ? (
            <div className="mt-6 flex flex-1 flex-col items-center justify-center rounded-xl border border-[#1E283A] bg-[#0A0D12] px-6 py-12 text-center">
              <Users className="h-8 w-8 text-[#5C6980]" />
              <h4 className="mt-3 font-display text-sm font-bold text-[#F3EDE0]">No pipeline data yet</h4>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#9AA5B8]">
                Import a spreadsheet of factories or add your first manufacturer contact to see stage distribution here.
              </p>
              <button
                type="button"
                onClick={onOpenAddLead}
                className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add first lead</span>
              </button>
            </div>
          ) : (
            <div className="mt-6 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.stageBreakdown} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#9AA5B8', fontSize: 12 }}
                  />
                  <YAxis
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#9AA5B8', fontSize: 12 }}
                  />
                  <Tooltip
                    cursor={{ fill: '#161D2B' }}
                    contentStyle={{
                      backgroundColor: '#0A0D12',
                      border: '1px solid #233046',
                      borderRadius: '10px',
                      color: '#F3EDE0',
                      fontSize: '12px',
                    }}
                    formatter={(val, _name, item) => {
                      const payload = item?.payload as { valueUgx?: number } | undefined;
                      const numericVal = typeof val === 'number' ? val : Number(val) || 0;
                      return [
                        `${numericVal} lead${numericVal === 1 ? '' : 's'} (${formatUgx(payload?.valueUgx || 0)})`,
                        'Pipeline',
                      ];
                    }}
                  />
                  <Bar dataKey="count" radius={[8, 8, 2, 2]} maxBarSize={44}>
                    {data.stageBreakdown.map((entry) => (
                      <Cell key={entry.stage} fill={STAGE_META[entry.stage].chartColor} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Today's Follow-Ups */}
        <div className="bento-card p-6 lg:col-span-5 flex flex-col">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#F3EDE0]">Today&apos;s follow-ups</h3>
              <p className="mt-0.5 text-xs text-[#9AA5B8]">
                Scheduled callbacks and overdue tasks
              </p>
            </div>
            <CalendarClock className="h-5 w-5 text-[#B88B58] shrink-0" />
          </div>

          {data.todayFollowUps.length === 0 ? (
            <div className="mt-6 flex flex-1 flex-col items-center justify-center rounded-xl border border-[#1E283A] bg-[#0A0D12] px-6 py-12 text-center">
              <p className="font-display text-sm font-bold text-[#F3EDE0]">No follow-ups due today</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#9AA5B8]">
                When you set a next follow-up date on any lead or log a callback task, it will appear here.
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#1E283A]">
              {data.todayFollowUps.map((item, idx) => (
                <li
                  key={`${item.leadId}-${item.logId || idx}`}
                  className="flex items-start justify-between gap-3 py-3.5 first:pt-2"
                >
                  <button
                    type="button"
                    onClick={() => onOpenLeads(item.leadId)}
                    className="min-w-0 flex-1 text-left group"
                  >
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#F3EDE0] group-hover:text-[#2E8BFF] truncate">
                      <span className="truncate">{item.companyName}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#9AA5B8] line-clamp-1">{item.summary}</p>
                    <div className="mt-1 flex items-center gap-1.5 text-xs">
                      <span className={item.overdue ? 'font-semibold text-[#B88B58]' : 'text-[#9AA5B8]'}>
                        {item.overdue ? 'Overdue' : 'Due'} {formatShortDate(item.dueAt)}
                      </span>
                      {item.phone && (
                        <>
                          <span className="text-[#5C6980]" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-[#9AA5B8] tabular-nums">{item.phone}</span>
                        </>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFollowUp(item.leadId, item.logId)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#233046] bg-[#161D2B] text-[#F3EDE0] transition-colors hover:border-[#2E8BFF] hover:text-[#2E8BFF]"
                    title={item.logId ? 'Mark follow-up done' : 'Open lead'}
                    aria-label={item.logId ? 'Mark follow-up done' : 'Open lead'}
                  >
                    {item.logId ? <Check className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Bottom Grid: Lead Product + Recent Activity */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="bento-card p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#F3EDE0]">Top products</h3>
              <p className="mt-0.5 text-xs text-[#9AA5B8]">
                Lead product pricing · editable until supplier quotes finalize
              </p>
            </div>
            {leadProduct && (
              <button
                type="button"
                onClick={() => openEditProduct(leadProduct)}
                className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-[#233046] bg-[#161D2B] px-3 py-1.5 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Edit price</span>
              </button>
            )}
          </div>

          {leadProduct ? (
            <div className="mt-5 space-y-5">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#233046] bg-[#0A0D12] text-[#2E8BFF]">
                  <Package className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display text-base font-bold text-[#F3EDE0]">
                    {leadProduct.name}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#9AA5B8]">
                    <span>{leadProduct.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[#B88B58]">{leadProduct.sku}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">Supplier {leadProduct.supplierVerification}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-[#1E283A] pt-4 sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-[#9AA5B8]">Selling price</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F3EDE0] tabular-nums">
                    {leadProduct.unitPriceUgx > 0 ? formatUgx(leadProduct.unitPriceUgx) : 'Not set'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9AA5B8]">Supplier cost</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F3EDE0] tabular-nums">
                    {leadProduct.supplierCostUgx > 0 ? formatUgx(leadProduct.supplierCostUgx) : 'Not set'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9AA5B8]">Delivery cost</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F3EDE0] tabular-nums">
                    {leadProduct.deliveryCostUgx > 0 ? formatUgx(leadProduct.deliveryCostUgx) : 'Not set'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#9AA5B8]">Profit / unit</div>
                  <div
                    className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                      leadProduct.unitPriceUgx === 0
                        ? 'text-[#6D7A90]'
                        : profitPerUnit >= 0
                          ? 'text-[#2E8BFF]'
                          : 'text-[#B88B58]'
                    }`}
                  >
                    {leadProduct.unitPriceUgx > 0 ? formatUgx(profitPerUnit) : '—'}
                  </div>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#6D7A90]">
                0 units sold yet. Full catalog management for sealing, filling, and packaging equipment unlocks in Phase 3.
              </p>
            </div>
          ) : (
            <p className="mt-6 text-sm text-[#9AA5B8]">No products added yet.</p>
          )}
        </div>

        {/* Recent Activity */}
        <div className="bento-card p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#F3EDE0]">Recent activity</h3>
              <p className="mt-0.5 text-xs text-[#9AA5B8]">Latest actions recorded in this workspace</p>
            </div>
          </div>

          {data.recentActivity.length === 0 ? (
            <div className="mt-6 rounded-xl border border-[#1E283A] bg-[#0A0D12] px-6 py-10 text-center">
              <p className="font-display text-sm font-bold text-[#F3EDE0]">No recent activity</p>
              <p className="mt-1 text-xs text-[#9AA5B8]">
                Lead additions, CSV imports, stage moves, and price updates will log here automatically.
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#1E283A]">
              {data.recentActivity.slice(0, 7).map((item) => (
                <li key={item.id} className="flex items-baseline justify-between gap-4 py-3 first:pt-1">
                  <p className="text-sm text-[#F3EDE0] min-w-0">
                    <span className="font-semibold">{item.actorName}</span>{' '}
                    <span className="text-[#9AA5B8]">{item.action}</span>{' '}
                    <span className="font-medium text-[#C7D0DE]">{item.target}</span>
                  </p>
                  <span className="shrink-0 text-xs text-[#6D7A90] tabular-nums">
                    {formatRelativeTime(item.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Inline Editable Price Modal */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-product-title"
          onClick={() => setEditingProduct(null)}
        >
          <div
            className="bento-card w-full max-w-md p-6 text-[#F3EDE0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="edit-product-title" className="font-display text-lg font-bold">
                  Edit pricing
                </h3>
                <p className="mt-0.5 text-xs text-[#9AA5B8]">{editingProduct.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {productError && (
              <div className="mt-4 rounded-xl border border-[#B88B58]/50 bg-[#1B1712] px-3.5 py-2.5 text-xs font-medium text-[#E7C9A4]">
                {productError}
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="mt-5 space-y-4">
              <div>
                <label htmlFor="prod-price" className="block text-xs font-semibold text-[#C7D0DE]">
                  Selling price (UGX)
                </label>
                <input
                  id="prod-price"
                  type="number"
                  min="0"
                  step="1000"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 font-mono text-sm text-[#F3EDE0] tabular-nums focus:border-[#2E8BFF] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prod-supplier-cost" className="block text-xs font-semibold text-[#C7D0DE]">
                    Supplier cost (UGX)
                  </label>
                  <input
                    id="prod-supplier-cost"
                    type="number"
                    min="0"
                    step="1000"
                    value={supplierCost}
                    onChange={(e) => setSupplierCost(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 font-mono text-sm text-[#F3EDE0] tabular-nums focus:border-[#2E8BFF] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="prod-delivery-cost" className="block text-xs font-semibold text-[#C7D0DE]">
                    Delivery cost (UGX)
                  </label>
                  <input
                    id="prod-delivery-cost"
                    type="number"
                    min="0"
                    step="1000"
                    value={deliveryCost}
                    onChange={(e) => setDeliveryCost(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 font-mono text-sm text-[#F3EDE0] tabular-nums focus:border-[#2E8BFF] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-xs">
                <span className="font-medium text-[#9AA5B8]">Estimated profit per unit</span>
                <span className="font-mono font-semibold text-[#2E8BFF] tabular-nums">
                  {formatUgx((Number(unitPrice) || 0) - (Number(supplierCost) || 0) - (Number(deliveryCost) || 0))}
                </span>
              </div>

              <div>
                <label htmlFor="prod-supplier-name" className="block text-xs font-semibold text-[#C7D0DE]">
                  Supplier name
                </label>
                <input
                  id="prod-supplier-name"
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="prod-verification" className="block text-xs font-semibold text-[#C7D0DE]">
                  Supplier verification status
                </label>
                <select
                  id="prod-verification"
                  value={verification}
                  onChange={(e) => setVerification(e.target.value as SupplierVerificationStatus)}
                  className="mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
                >
                  <option value="unverified">Unverified</option>
                  <option value="pending">Pending review</option>
                  <option value="verified">Verified</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="rounded-xl px-4 py-2.5 text-xs font-semibold text-[#9AA5B8] hover:bg-[#161D2B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="rounded-xl bg-[#2E8BFF] px-5 py-2.5 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
                >
                  {savingProduct ? 'Saving...' : 'Save pricing'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
