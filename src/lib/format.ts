import type { LeadStage, Order } from '../types';

export const STAGE_META: Record<
  LeadStage,
  { label: string; colorClass: string; chartColor: string }
> = {
  new: { label: 'New', colorClass: 'text-[#60A5FA]', chartColor: '#2E8BFF' },
  contacted: { label: 'Contacted', colorClass: 'text-[#93C5FD]', chartColor: '#5BA4FF' },
  qualified: { label: 'Qualified', colorClass: 'text-[#5EEAD4]', chartColor: '#2DD4BF' },
  quoted: { label: 'Quoted', colorClass: 'text-[#D7B284]', chartColor: '#B88B58' },
  won: { label: 'Won', colorClass: 'text-[#4ADE80]', chartColor: '#22C55E' },
  lost: { label: 'Lost', colorClass: 'text-[#9AA5B8]', chartColor: '#475569' },
};

export const LEAD_STAGES: LeadStage[] = ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost'];

export function formatUgx(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `UGX ${safe.toLocaleString('en-UG')}`;
}

export function getOrderTotalUgx(
  order: Pick<Order, 'quantity' | 'unitPriceUgx' | 'deliveryFeeUgx' | 'totalAmount'>
): number {
  const computed = (order.quantity || 0) * (order.unitPriceUgx || 0) + (order.deliveryFeeUgx || 0);
  if (computed > 0) return computed;
  return order.totalAmount !== undefined && Number.isFinite(order.totalAmount)
    ? Math.max(0, order.totalAmount)
    : 0;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-UG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatRelativeTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return formatShortDate(iso);
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
