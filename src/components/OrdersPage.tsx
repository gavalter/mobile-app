import { useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  X,
  FileText,
  Truck,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatShortDate, formatUgx, getOrderTotalUgx } from '../lib/format';
import { cacheRecords, getCachedRecords } from '../lib/offlineStore';
import type {
  AuthUser,
  DeliveryStatus,
  Lead,
  Order,
  OrderStatus,
  PreparedQuoteResult,
  Product,
} from '../types';

interface OrdersPageProps {
  user: AuthUser;
  leads: Lead[];
  onRefreshOverview: () => Promise<void>;
  onApprovalQueued: () => void;
  preselectedLeadId?: string | null;
  onClearPreselectedLead?: () => void;
}

const INPUT =
  'mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none';

const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  quote: 'Quote',
  awaiting_payment: 'Awaiting Payment',
  paid: 'Paid',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  pending: 'Pending',
  packing: 'Packing',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
};

export function OrdersPage({
  user,
  leads,
  onRefreshOverview,
  onApprovalQueued,
  preselectedLeadId,
  onClearPreselectedLead,
}: OrdersPageProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [leadId, setLeadId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('0');
  const [deliveryFee, setDeliveryFee] = useState('0');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [preparedQuote, setPreparedQuote] = useState<PreparedQuoteResult | null>(null);

  const [managing, setManaging] = useState<Order | null>(null);
  const [payAmount, setPayAmount] = useState('0');
  const [payMethod, setPayMethod] = useState('MTN Mobile Money');
  const [payRef, setPayRef] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus>('pending');
  const [orderStatus, setOrderStatus] = useState<OrderStatus>('awaiting_payment');

  const isAdmin = user.role === 'admin';

  const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    setOfflineSavedAt(null);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const [ordCache, prodCache] = await Promise.all([
        getCachedRecords<Order[]>('orders'),
        getCachedRecords<Product[]>('products'),
      ]);
      const cachedOrders = ordCache?.data ?? [];
      const cachedProducts = prodCache?.data ?? [];
      setOrders(cachedOrders);
      setProducts(cachedProducts);
      setOfflineSavedAt(ordCache?.savedAt || prodCache?.savedAt || 'local cache');
      if (!productId && cachedProducts[0]) {
        setProductId(cachedProducts[0].id);
        setUnitPrice(String(cachedProducts[0].unitPriceUgx));
        setDeliveryFee(String(cachedProducts[0].deliveryCostUgx));
      }
      setLoading(false);
      return;
    }
    try {
      const [ordRes, prodRes] = await Promise.all([api.getOrders(), api.getProducts()]);
      setOrders(ordRes.orders);
      setProducts(prodRes.products);
      await Promise.all([
        cacheRecords('orders', ordRes.orders),
        cacheRecords('products', prodRes.products),
      ]);
      if (!productId && prodRes.products[0]) {
        setProductId(prodRes.products[0].id);
        setUnitPrice(String(prodRes.products[0].unitPriceUgx));
        setDeliveryFee(String(prodRes.products[0].deliveryCostUgx));
      }
    } catch (err) {
      const [ordCache, prodCache] = await Promise.all([
        getCachedRecords<Order[]>('orders'),
        getCachedRecords<Product[]>('products'),
      ]);
      if (ordCache?.data) {
        setOrders(ordCache.data);
        if (prodCache?.data) setProducts(prodCache.data);
        setOfflineSavedAt(ordCache.savedAt);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load orders.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!preselectedLeadId) return;
    const match = leads.find((x) => x.id === preselectedLeadId);
    if (match) {
      setLeadId(match.id);
      setCustomerName(match.companyName);
      setCustomerPhone(match.phone);
      setDeliveryAddress(match.location);
      setPreparedQuote(null);
      setCreateOpen(true);
    }
    onClearPreselectedLead?.();
  }, [preselectedLeadId, leads, onClearPreselectedLead]);

  const handleSelectLead = (id: string) => {
    setLeadId(id);
    const l = leads.find((x) => x.id === id);
    if (l) {
      setCustomerName(l.companyName);
      setCustomerPhone(l.phone);
      setDeliveryAddress(l.location);
    }
  };

  const handleSelectProduct = (id: string) => {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (p) {
      setUnitPrice(String(p.unitPriceUgx));
      setDeliveryFee(String(p.deliveryCostUgx));
    }
  };

  const handlePrepareWithAi = async () => {
    setAiLoading(true);
    setError(null);
    try {
      const q = await api.aiPrepareQuote({
        customerName: customerName || undefined,
        productId: productId || undefined,
        leadId: leadId || undefined,
        quantity: Number(quantity) || 1,
        deliveryFeeUgx: Number(deliveryFee) || 0,
        notes: notes || undefined,
      });
      setPreparedQuote(q);
      if (q.coverMessage && !notes) {
        setNotes(q.coverMessage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare quote with AI.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreateOrder = async (e: FormEvent, queueForApproval = false) => {
    e.preventDefault();
    const selectedProduct = products.find((p) => p.id === productId);
    const prodName = selectedProduct?.name || 'Handheld Inkjet Batch Printer';
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (queueForApproval) {
        await api.createApproval({
          actionType: 'create_quote',
          title: `Quotation: ${customerName.trim()} (${Number(quantity) || 1}× ${prodName})`,
          summary: `Total ${formatUgx((Number(quantity) || 1) * (Number(unitPrice) || 0) + (Number(deliveryFee) || 0))}`,
          source: preparedQuote ? 'ai' : 'user',
          payload: {
            leadId: leadId || null,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            productId: productId || null,
            productName: prodName,
            quantity: Number(quantity) || 1,
            unitPriceUgx: Number(unitPrice) || 0,
            deliveryFeeUgx: Number(deliveryFee) || 0,
            deliveryAddress: deliveryAddress.trim(),
            notes: notes.trim(),
          },
        });
        setNotice(`Quotation for ${customerName.trim()} queued for Admin approval.`);
        onApprovalQueued();
      } else {
        await api.createOrder({
          leadId: leadId || null,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          productId: productId || null,
          productName: prodName,
          quantity: Number(quantity) || 1,
          unitPriceUgx: Number(unitPrice) || 0,
          deliveryFeeUgx: Number(deliveryFee) || 0,
          deliveryAddress: deliveryAddress.trim(),
          status: 'quote',
          notes: notes.trim(),
        });
        setNotice(`Created quotation for ${customerName.trim()}.`);
      }
      setCreateOpen(false);
      setPreparedQuote(null);
      setNotes('');
      await load();
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save quotation.');
    } finally {
      setSaving(false);
    }
  };

  const openManage = (o: Order) => {
    setManaging(o);
    setPayAmount(String(o.amountPaidUgx || getOrderTotalUgx(o)));
    setPayMethod(o.paymentMethod || (o.selarReference || o.selarTransactionId ? 'Selar' : 'MTN Mobile Money'));
    setPayRef(o.paymentReference || o.selarReference || o.selarTransactionId || '');
    setDeliveryStatus(o.deliveryStatus);
    setOrderStatus(o.status);
  };

  const handleUpdateOrder = async (e: FormEvent, asApproval = false) => {
    e.preventDefault();
    if (!managing) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (asApproval || !isAdmin) {
        await api.createApproval({
          actionType: 'confirm_order_payment',
          title: `Confirm payment for ${managing.orderNumber}`,
          summary: `${managing.customerName} · ${formatUgx(Number(payAmount) || 0)} via ${payMethod}${payRef ? ` (Ref: ${payRef})` : ''}`,
          source: 'user',
          payload: {
            orderId: managing.id,
            amountPaidUgx: Number(payAmount) || 0,
            paymentMethod: payMethod,
            paymentReference: payRef.trim(),
          },
        });
        setNotice(`Payment confirmation for ${managing.orderNumber} sent to Approval Queue.`);
        onApprovalQueued();
      } else {
        await api.updateOrder(managing.id, {
          status: orderStatus,
          deliveryStatus,
          amountPaidUgx: Number(payAmount) || 0,
          paymentMethod: payMethod,
          paymentReference: payRef.trim(),
        });
        setNotice(`Updated ${managing.orderNumber}.`);
      }
      setManaging(null);
      await load();
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update order.');
    } finally {
      setSaving(false);
    }
  };

  const isConfirmedOrder = (o: Order) =>
    ['paid', 'dispatched', 'delivered'].includes(o.status) ||
    /paid|completed|success/i.test(o.paymentStatus || '');
  const confirmedOrders = orders.filter(isConfirmedOrder);
  const revenueUgx = confirmedOrders.reduce((sum, o) => sum + getOrderTotalUgx(o), 0);
  const collectedUgx = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + (o.amountPaidUgx || 0), 0);

  return (
    <div className="space-y-6">
      <div className="bento-card p-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
            Quotations · Payments · Logistics
          </p>
          <h2 className="font-display text-2xl font-bold text-[#F3EDE0]">Orders &amp; fulfillment</h2>
          <p className="text-xs text-[#9AA5B8]">
            Prepare quotations with AI, track customer payments, and update delivery fulfillment. Payment confirmation requires Admin approval.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setPreparedQuote(null);
            setCreateOpen(true);
          }}
          className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
        >
          <Plus className="h-4 w-4" />
          <span>New quotation</span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bento-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Total Records</p>
          <p className="mt-2 font-display text-2xl font-bold text-[#F3EDE0] tabular-nums">{orders.length}</p>
        </div>
        <div className="bento-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Confirmed Orders</p>
          <p className="mt-2 font-display text-2xl font-bold text-[#2E8BFF] tabular-nums">{confirmedOrders.length}</p>
        </div>
        <div className="bento-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Confirmed Sales</p>
          <p className="mt-2 font-display text-xl font-bold text-[#F3EDE0] tabular-nums">{formatUgx(revenueUgx)}</p>
        </div>
        <div className="bento-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Collected Payments</p>
          <p className="mt-2 font-display text-xl font-bold text-[#B88B58] tabular-nums">{formatUgx(collectedUgx)}</p>
        </div>
      </div>

      {offlineSavedAt && (
        <div className="flex items-center gap-2 rounded-xl border border-[#2E8BFF]/40 bg-[#0F1B2B] px-4 py-3 text-xs text-[#BFDBFE]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#2E8BFF]" />
          <span>
            Offline mode — showing cached orders and products
            {offlineSavedAt !== 'local cache' ? ` (saved ${formatShortDate(offlineSavedAt)})` : ''}.
          </span>
        </div>
      )}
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
        <div className="bento-card h-56 animate-pulse" />
      ) : orders.length === 0 ? (
        <div className="bento-card px-6 py-16 text-center space-y-2">
          <FileText className="mx-auto h-9 w-9 text-[#5C6980]" />
          <h3 className="font-display text-base font-bold text-[#F3EDE0]">No quotations or orders yet</h3>
          <p className="mx-auto max-w-md text-xs text-[#9AA5B8]">
            Create your first customer quotation above or use AI Prepare Quotation to draft terms with clear assumptions.
          </p>
        </div>
      ) : (
        <div className="bento-card overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[#1E283A] bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
              <tr>
                <th className="px-6 py-3.5 font-semibold">Order</th>
                <th className="px-4 py-3.5 font-semibold">Customer &amp; Item</th>
                <th className="px-4 py-3.5 font-semibold">Status</th>
                <th className="px-4 py-3.5 font-semibold">Logistics</th>
                <th className="px-4 py-3.5 font-semibold text-right">Total / Paid</th>
                <th className="px-6 py-3.5 font-semibold text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E283A]">
              {orders.map((o) => {
                const total = getOrderTotalUgx(o);
                const websiteRef = o.selarReference || o.selarTransactionId || o.orderReference;
                return (
                  <tr key={o.id} className="hover:bg-[#161D2B]/60">
                    <td className="px-6 py-4">
                      <div className="font-mono font-semibold text-[#F3EDE0]">{o.orderNumber}</div>
                      <div className="text-[11px] text-[#6D7A90]">{formatShortDate(o.createdAt)}</div>
                      {websiteRef && (
                        <div className="mt-0.5 font-mono text-[10px] text-[#2E8BFF]">
                          Ref: {websiteRef}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <div className="font-semibold text-[#F3EDE0]">{o.customerName}</div>
                      <div className="text-[11px] text-[#9AA5B8]">
                        {o.quantity}× {o.productName}
                      </div>
                      {o.paymentStatus && (
                        <div className="mt-0.5 text-[10px] text-[#B88B58]">
                          Payment status: {o.paymentStatus}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`font-semibold ${
                          o.status === 'paid' || o.status === 'delivered'
                            ? 'text-[#2E8BFF]'
                            : o.status === 'cancelled'
                              ? 'text-[#6D7A90]'
                              : 'text-[#B88B58]'
                        }`}
                      >
                        {ORDER_STATUS_LABEL[o.status]}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="inline-flex items-center gap-1.5 text-[#C7D0DE]">
                        <Truck className="h-3.5 w-3.5 text-[#6D7A90]" />
                        <span>{DELIVERY_STATUS_LABEL[o.deliveryStatus]}</span>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right font-mono tabular-nums">
                      <div className="text-[#F3EDE0] font-semibold">{formatUgx(total)}</div>
                      <div className="text-[11px] text-[#9AA5B8]">Paid: {formatUgx(o.amountPaidUgx)}</div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => openManage(o)}
                        className="min-h-[34px] rounded-lg border border-[#233046] bg-[#161D2B] px-3 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                      >
                        {isAdmin ? 'Update' : 'Request payment confirm'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* New Quotation Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="bento-card w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 text-[#F3EDE0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold">Prepare quotation</h3>
                <p className="mt-0.5 text-xs text-[#9AA5B8]">
                  Uses real product pricing and explicitly flags missing assumptions before saving.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateOrder(e, false)} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Link CRM Lead (optional)</label>
                  <select value={leadId} onChange={(e) => handleSelectLead(e.target.value)} className={INPUT}>
                    <option value="">Manual customer entry</option>
                    {leads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.companyName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Product</label>
                  <select value={productId} onChange={(e) => handleSelectProduct(e.target.value)} className={INPUT}>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.unitPriceUgx > 0 ? formatUgx(p.unitPriceUgx) : 'Unpriced'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Customer name</label>
                  <input
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Company or buyer name"
                    className={INPUT}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Phone / WhatsApp</label>
                  <input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+256 7XX XXX XXX"
                    className={`${INPUT} font-mono`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className={`${INPUT} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Unit price</label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    className={`${INPUT} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Delivery fee</label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={deliveryFee}
                    onChange={(e) => setDeliveryFee(e.target.value)}
                    className={`${INPUT} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#C7D0DE]">Delivery location</label>
                <input
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Industrial Area, Kampala..."
                  className={INPUT}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E283A] bg-[#0A0D12] px-4 py-3 text-xs">
                <span className="text-[#9AA5B8]">
                  Calculated Total:{' '}
                  <strong className="font-mono text-[#F3EDE0] tabular-nums">
                    {formatUgx((Number(quantity) || 1) * (Number(unitPrice) || 0) + (Number(deliveryFee) || 0))}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void handlePrepareWithAi()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2E8BFF]/50 bg-[#0F1B2B] px-3 py-1.5 text-xs font-semibold text-[#2E8BFF] hover:bg-[#15263D] disabled:opacity-50"
                >
                  {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Terminal className="h-3.5 w-3.5" />}
                  <span>AI prepare quote</span>
                </button>
              </div>

              {preparedQuote && (
                <div className="rounded-xl border border-[#1E283A] bg-[#0D1119] p-4 space-y-2.5 text-xs">
                  <p className="font-mono text-[11px] uppercase tracking-wider text-[#B88B58]">
                    AI Draft Cover &amp; Assumptions
                  </p>
                  <p className="text-[#C7D0DE] leading-relaxed">{preparedQuote.coverMessage}</p>
                  {preparedQuote.assumptions.length > 0 && (
                    <ul className="space-y-1 text-[#E7C9A4] border-t border-[#1E283A] pt-2">
                      {preparedQuote.assumptions.map((a, idx) => (
                        <li key={idx} className="flex gap-2">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#B88B58]" />
                          <span>{a}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#C7D0DE]">Quotation notes / terms</label>
                <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={INPUT} />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#1E283A]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="min-h-[40px] rounded-xl px-4 text-xs font-semibold text-[#9AA5B8] hover:bg-[#161D2B]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || !customerName.trim()}
                  onClick={(e) => void handleCreateOrder(e, true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#233046] bg-[#161D2B] px-4 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#2E8BFF]" />
                  <span>Queue for approval</span>
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] rounded-xl bg-[#2E8BFF] px-5 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save as Quote'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Payment & Logistics Modal */}
      {managing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          onClick={() => setManaging(null)}
        >
          <div
            className="bento-card w-full max-w-md p-6 text-[#F3EDE0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold">{managing.orderNumber}</h3>
                <p className="mt-0.5 text-xs text-[#9AA5B8]">{managing.customerName}</p>
              </div>
              <button
                type="button"
                onClick={() => setManaging(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(managing.orderReference ||
              managing.selarReference ||
              managing.selarTransactionId ||
              managing.paymentStatus ||
              managing.shippingAddress) && (
              <div className="mt-4 rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-[11px] space-y-1 text-[#C7D0DE]">
                {managing.orderReference && (
                  <div>
                    <span className="text-[#9AA5B8]">Order ref: </span>
                    <span className="font-mono text-[#F3EDE0]">{managing.orderReference}</span>
                  </div>
                )}
                {(managing.selarReference || managing.selarTransactionId) && (
                  <div>
                    <span className="text-[#9AA5B8]">Selar ref: </span>
                    <span className="font-mono text-[#2E8BFF]">
                      {managing.selarReference || managing.selarTransactionId}
                    </span>
                  </div>
                )}
                {managing.paymentStatus && (
                  <div>
                    <span className="text-[#9AA5B8]">Gateway status: </span>
                    <span className="text-[#B88B58]">{managing.paymentStatus}</span>
                  </div>
                )}
                {managing.shippingAddress && (
                  <div>
                    <span className="text-[#9AA5B8]">Shipping: </span>
                    <span>{managing.shippingAddress}</span>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={(e) => void handleUpdateOrder(e, !isAdmin)} className="mt-5 space-y-4">
              {isAdmin && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#C7D0DE]">Order status</label>
                    <select value={orderStatus} onChange={(e) => setOrderStatus(e.target.value as OrderStatus)} className={INPUT}>
                      {Object.entries(ORDER_STATUS_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#C7D0DE]">Delivery</label>
                    <select value={deliveryStatus} onChange={(e) => setDeliveryStatus(e.target.value as DeliveryStatus)} className={INPUT}>
                      {Object.entries(DELIVERY_STATUS_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#C7D0DE]">Amount paid (UGX)</label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className={`${INPUT} font-mono tabular-nums`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Method</label>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={INPUT}>
                    <option>MTN Mobile Money</option>
                    <option>Airtel Money</option>
                    <option>Selar</option>
                    <option>Bank Transfer</option>
                    <option>Cash on Delivery</option>
                    {payMethod &&
                      !['MTN Mobile Money', 'Airtel Money', 'Selar', 'Bank Transfer', 'Cash on Delivery'].includes(
                        payMethod
                      ) && <option value={payMethod}>{payMethod}</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Reference</label>
                  <input
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Txn ID"
                    className={`${INPUT} font-mono`}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1E283A]">
                <button
                  type="button"
                  onClick={() => setManaging(null)}
                  className="min-h-[40px] rounded-xl px-4 text-xs font-semibold text-[#9AA5B8] hover:bg-[#161D2B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] rounded-xl bg-[#2E8BFF] px-5 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : isAdmin ? 'Save update' : 'Submit for approval'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
