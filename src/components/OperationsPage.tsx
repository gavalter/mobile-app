import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Truck,
  FileSpreadsheet,
  Receipt,
  Wrench,
  Plus,
  X,
  Trash2,
  GitBranch,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Lock,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelativeTime, formatUgx } from '../lib/format';
import type {
  AuthUser,
  Customer,
  Expense,
  ExpenseCategory,
  FinancePnlSummary,
  Lead,
  Order,
  Product,
  Supplier,
  SupplierQuote,
  SupplierQuoteStatus,
  SupplierVerificationStatus,
  TraceabilityReport,
  WarrantyClaim,
  WarrantyStatus,
  WarrantyType,
} from '../types';

type OpTab = 'customers' | 'suppliers' | 'procurement' | 'finance' | 'warranty';

const INPUT =
  'mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none';

const EXPENSE_LABELS: Record<ExpenseCategory, string> = {
  procurement: 'Procurement',
  shipping: 'Shipping / Freight',
  customs: 'Customs & Tax',
  local_delivery: 'Local Delivery',
  marketing: 'Marketing',
  operations: 'Operations',
  salaries: 'Salaries / Agents',
  warranty: 'Warranty / Service',
  other: 'Other',
};

const WARRANTY_STATUS_LABEL: Record<WarrantyStatus, string> = {
  open: 'Open',
  inspecting: 'Inspecting',
  repairing: 'Repairing',
  resolved: 'Resolved',
  closed: 'Closed',
};

interface OperationsPageProps {
  user: AuthUser;
  leads: Lead[];
  onRefreshWorkspace: () => Promise<void>;
}

export function OperationsPage({ user, leads, onRefreshWorkspace }: OperationsPageProps) {
  const isAdmin = user.role === 'admin' || user.role === 'super_admin';
  const [tab, setTab] = useState<OpTab>('customers');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierQuotes, setSupplierQuotes] = useState<SupplierQuote[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [pnl, setPnl] = useState<FinancePnlSummary | null>(null);
  const [claims, setClaims] = useState<WarrantyClaim[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);

  // Traceability drawer
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceLoading, setTraceLoading] = useState(false);
  const [traceData, setTraceData] = useState<TraceabilityReport | null>(null);

  // Forms
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [convertLeadId, setConvertLeadId] = useState('');
  const [cusForm, setCusForm] = useState({
    companyName: '',
    contactName: '',
    phone: '',
    email: '',
    location: '',
    industry: '',
    taxId: '',
    notes: '',
  });

  const [addSupplierOpen, setAddSupplierOpen] = useState(false);
  const [supForm, setSupForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    country: '',
    city: '',
    categories: '',
    leadTimeDays: '14',
    verification: 'unverified' as SupplierVerificationStatus,
    notes: '',
  });

  const [addQuoteOpen, setAddQuoteOpen] = useState(false);
  const [sqForm, setSqForm] = useState({
    supplierId: '',
    supplierName: '',
    productId: '',
    productName: 'Handheld Inkjet Batch Printer',
    moq: '1',
    unitCostUgx: '0',
    freightCostUgx: '0',
    customsTaxUgx: '0',
    localDeliveryUgx: '0',
    leadTimeDays: '14',
    status: 'received' as SupplierQuoteStatus,
    notes: '',
  });

  const [addExpenseOpen, setAddExpenseOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    title: '',
    category: 'operations' as ExpenseCategory,
    amountUgx: '',
    orderId: '',
    supplierId: '',
    paymentMethod: 'MTN MoMo',
    reference: '',
    notes: '',
  });

  const [addClaimOpen, setAddClaimOpen] = useState(false);
  const [claimForm, setClaimForm] = useState({
    type: 'warranty' as WarrantyType,
    customerId: '',
    customerName: '',
    orderId: '',
    productId: '',
    productName: '',
    serialNumber: '',
    issueSummary: '',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, sRes, qRes, wRes, pRes, oRes] = await Promise.all([
        api.getCustomers(),
        api.getSuppliers(),
        api.getSupplierQuotes(),
        api.getWarrantyClaims(),
        api.getProducts(),
        api.getOrders(),
      ]);
      setCustomers(cRes.customers);
      setSuppliers(sRes.suppliers);
      setSupplierQuotes(qRes.quotes);
      setClaims(wRes.claims);
      setProducts(pRes.products);
      setOrders(oRes.orders);

      if (isAdmin) {
        const [eRes, pnlRes] = await Promise.all([api.getExpenses(), api.getFinancePnl()]);
        setExpenses(eRes.expenses);
        setPnl(pnlRes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load operations records.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openTrace = async (entityId: string) => {
    setTraceOpen(true);
    setTraceLoading(true);
    setTraceData(null);
    try {
      const report = await api.getTraceability(entityId);
      setTraceData(report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load traceability chain.');
      setTraceOpen(false);
    } finally {
      setTraceLoading(false);
    }
  };

  const handleCreateCustomer = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.createCustomer(cusForm);
      setAddCustomerOpen(false);
      setCusForm({ companyName: '', contactName: '', phone: '', email: '', location: '', industry: '', taxId: '', notes: '' });
      setNotice('Customer record created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create customer.');
    }
  };

  const handleConvertLead = async () => {
    if (!convertLeadId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.convertLeadToCustomer(convertLeadId);
      setConvertLeadId('');
      setNotice(
        res.alreadyConverted
          ? `${res.customer.companyName} is already linked as a customer.`
          : `Converted lead to customer ${res.customer.companyName} (${res.customer.id}).`
      );
      await Promise.all([loadAll(), onRefreshWorkspace()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not convert lead.');
    }
  };

  const handleDeleteCustomer = async (id: string, name: string) => {
    setError(null);
    try {
      await api.deleteCustomer(id);
      setNotice(`Removed customer ${name}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete customer.');
    }
  };

  const handleCreateSupplier = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.createSupplier({
        ...supForm,
        leadTimeDays: Number(supForm.leadTimeDays) || 0,
      });
      setAddSupplierOpen(false);
      setSupForm({
        name: '',
        contactPerson: '',
        phone: '',
        email: '',
        country: '',
        city: '',
        categories: '',
        leadTimeDays: '14',
        verification: 'unverified',
        notes: '',
      });
      setNotice('Supplier added to directory.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add supplier.');
    }
  };

  const handleCreateSupplierQuote = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const chosenSup = suppliers.find((s) => s.id === sqForm.supplierId);
    const chosenProd = products.find((p) => p.id === sqForm.productId);
    try {
      const res = await api.createSupplierQuote({
        supplierId: sqForm.supplierId || null,
        supplierName: chosenSup?.name || sqForm.supplierName.trim(),
        productId: sqForm.productId || null,
        productName: chosenProd?.name || sqForm.productName.trim(),
        moq: Number(sqForm.moq) || 1,
        unitCostUgx: Number(sqForm.unitCostUgx) || 0,
        freightCostUgx: Number(sqForm.freightCostUgx) || 0,
        customsTaxUgx: Number(sqForm.customsTaxUgx) || 0,
        localDeliveryUgx: Number(sqForm.localDeliveryUgx) || 0,
        leadTimeDays: Number(sqForm.leadTimeDays) || 0,
        status: sqForm.status,
        notes: sqForm.notes,
      });
      setAddQuoteOpen(false);
      setNotice(`Saved ${res.quote.referenceNumber} — Landed unit cost: ${formatUgx(res.quote.landedUnitCostUgx)}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save supplier quotation.');
    }
  };

  const handleCreateExpense = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.createExpense({
        title: expForm.title.trim(),
        category: expForm.category,
        amountUgx: Number(expForm.amountUgx) || 0,
        orderId: expForm.orderId || null,
        supplierId: expForm.supplierId || null,
        paymentMethod: expForm.paymentMethod,
        reference: expForm.reference,
        notes: expForm.notes,
      });
      setAddExpenseOpen(false);
      setExpForm({
        title: '',
        category: 'operations',
        amountUgx: '',
        orderId: '',
        supplierId: '',
        paymentMethod: 'MTN MoMo',
        reference: '',
        notes: '',
      });
      setNotice('Expense recorded and P&L recalculated.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record expense.');
    }
  };

  const handleCreateClaim = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const chosenCus = customers.find((c) => c.id === claimForm.customerId);
    const chosenProd = products.find((p) => p.id === claimForm.productId);
    try {
      const res = await api.createWarrantyClaim({
        type: claimForm.type,
        customerId: claimForm.customerId || null,
        customerName: chosenCus?.companyName || claimForm.customerName.trim(),
        orderId: claimForm.orderId || null,
        productId: claimForm.productId || null,
        productName: chosenProd?.name || claimForm.productName.trim(),
        serialNumber: claimForm.serialNumber.trim(),
        issueSummary: claimForm.issueSummary.trim(),
      });
      setAddClaimOpen(false);
      setClaimForm({
        type: 'warranty',
        customerId: '',
        customerName: '',
        orderId: '',
        productId: '',
        productName: '',
        serialNumber: '',
        issueSummary: '',
      });
      setNotice(`Opened service ticket ${res.claim.ticketNumber}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create service ticket.');
    }
  };

  const handleClaimStatus = async (claim: WarrantyClaim, next: WarrantyStatus) => {
    setError(null);
    try {
      await api.updateWarrantyClaim(claim.id, { status: next });
      setNotice(`Updated ${claim.ticketNumber} to ${WARRANTY_STATUS_LABEL[next]}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update ticket.');
    }
  };

  const computedLanded =
    (Number(sqForm.unitCostUgx) || 0) +
    (Number(sqForm.freightCostUgx) || 0) +
    (Number(sqForm.customsTaxUgx) || 0) +
    (Number(sqForm.localDeliveryUgx) || 0);

  const convertibleLeads = leads.filter(
    (l) => !customers.some((c) => c.leadId === l.id)
  );

  return (
    <div className="space-y-6">
      <div className="bento-card p-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
            Connected Business Operations
          </p>
          <h2 className="font-display text-2xl font-bold text-[#F3EDE0]">
            Customers, supply chain, P&amp;L &amp; warranty
          </h2>
          <p className="text-xs text-[#9AA5B8]">
            Every record carries a unique ID for full traceability from prospect outreach to completed sale and after-sales service.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {tab === 'customers' && (
            <button
              type="button"
              onClick={() => setAddCustomerOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
            >
              <Plus className="h-4 w-4" />
              <span>Add customer</span>
            </button>
          )}
          {tab === 'suppliers' && isAdmin && (
            <button
              type="button"
              onClick={() => setAddSupplierOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
            >
              <Plus className="h-4 w-4" />
              <span>Add supplier</span>
            </button>
          )}
          {tab === 'procurement' && isAdmin && (
            <button
              type="button"
              onClick={() => setAddQuoteOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
            >
              <Plus className="h-4 w-4" />
              <span>Log supplier quote</span>
            </button>
          )}
          {tab === 'finance' && isAdmin && (
            <button
              type="button"
              onClick={() => setAddExpenseOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
            >
              <Plus className="h-4 w-4" />
              <span>Record expense</span>
            </button>
          )}
          {tab === 'warranty' && (
            <button
              type="button"
              onClick={() => setAddClaimOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2E8BFF] px-4 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
            >
              <Plus className="h-4 w-4" />
              <span>Open service ticket</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-5 overflow-x-auto border-b border-[#1E283A] px-1">
        {[
          { id: 'customers' as OpTab, label: `Customers (${customers.length})`, icon: Building2 },
          { id: 'suppliers' as OpTab, label: `Suppliers (${suppliers.length})`, icon: Truck },
          { id: 'procurement' as OpTab, label: `Procurement (${supplierQuotes.length})`, icon: FileSpreadsheet },
          { id: 'finance' as OpTab, label: 'Expenses & P&L', icon: Receipt },
          { id: 'warranty' as OpTab, label: `Warranty (${claims.length})`, icon: Wrench },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-xs sm:text-sm font-semibold transition-colors ${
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

      {loading ? (
        <div className="bento-card p-10 text-center text-xs text-[#9AA5B8]">Loading operations records...</div>
      ) : tab === 'customers' ? (
        <div className="space-y-4">
          {convertibleLeads.length > 0 && (
            <div className="bento-card p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <span className="text-xs font-semibold text-[#C7D0DE] shrink-0">Convert lead to customer:</span>
              <select
                value={convertLeadId}
                onChange={(e) => setConvertLeadId(e.target.value)}
                className="flex-1 rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 py-2 text-xs text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
              >
                <option value="">Select prospect...</option>
                {convertibleLeads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.companyName} {l.contactName ? `— ${l.contactName}` : ''} ({l.stage})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!convertLeadId}
                onClick={() => void handleConvertLead()}
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-[#161D2B] border border-[#233046] px-4 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60 disabled:opacity-40"
              >
                <span>Convert</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="bento-card overflow-x-auto">
            {customers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-[#F3EDE0]">No customer accounts yet</p>
                <p className="text-xs text-[#9AA5B8]">
                  Convert a qualified lead or add a company record manually. No fabricated accounts are pre-loaded.
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-[#1E283A] bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold">Company / ID</th>
                    <th className="px-4 py-3.5 font-semibold">Contact</th>
                    <th className="px-4 py-3.5 font-semibold">Location / Industry</th>
                    <th className="px-4 py-3.5 font-semibold">Origin</th>
                    <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E283A]">
                  {customers.map((c) => (
                    <tr key={c.id} className="hover:bg-[#161D2B]/40">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#F3EDE0]">{c.companyName}</div>
                        <div className="font-mono text-[10px] text-[#6D7A90]">{c.id}</div>
                      </td>
                      <td className="px-4 py-3.5 text-[#C7D0DE]">
                        <div>{c.contactName || '—'}</div>
                        <div className="text-[11px] text-[#9AA5B8]">{c.phone || c.email || '—'}</div>
                      </td>
                      <td className="px-4 py-3.5 text-[#9AA5B8]">
                        {c.location || '—'} {c.industry ? `· ${c.industry}` : ''}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-[#B88B58]">
                        {c.leadId ? `Lead ${c.leadId.slice(0, 8)}` : 'Direct'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void openTrace(c.id)}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#233046] bg-[#161D2B] px-2.5 text-[11px] font-semibold text-[#2E8BFF] hover:border-[#2E8BFF]/60"
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            <span>Trace</span>
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteCustomer(c.id, c.companyName)}
                              aria-label={`Delete ${c.companyName}`}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9AA5B8] hover:bg-[#1B1712] hover:text-[#E7C9A4]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : tab === 'suppliers' ? (
        <div className="bento-card overflow-x-auto">
          {suppliers.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F3EDE0]">No suppliers recorded yet</p>
              <p className="text-xs text-[#9AA5B8]">
                Add manufacturers and freight partners with verification status and lead times.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-[#1E283A] bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Supplier / ID</th>
                  <th className="px-4 py-3.5 font-semibold">Contact</th>
                  <th className="px-4 py-3.5 font-semibold">Location</th>
                  <th className="px-4 py-3.5 font-semibold">Lead Time</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E283A]">
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-[#F3EDE0]">{s.name}</div>
                      <div className="font-mono text-[10px] text-[#6D7A90]">{s.id}</div>
                    </td>
                    <td className="px-4 py-3.5 text-[#C7D0DE]">
                      <div>{s.contactPerson || '—'}</div>
                      <div className="text-[11px] text-[#9AA5B8]">{s.phone || s.email || '—'}</div>
                    </td>
                    <td className="px-4 py-3.5 text-[#9AA5B8]">
                      {[s.city, s.country].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-[#C7D0DE]">
                      {s.leadTimeDays} days
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono uppercase text-[11px]">
                      <span className={s.verification === 'verified' ? 'text-[#2E8BFF]' : 'text-[#B88B58]'}>
                        {s.verification}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : tab === 'procurement' ? (
        <div className="bento-card overflow-x-auto">
          {supplierQuotes.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F3EDE0]">No supplier quotations yet</p>
              <p className="text-xs text-[#9AA5B8]">
                Log supplier unit prices, freight, customs tax, and local delivery to automatically calculate landed unit costs.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-[#1E283A] bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">RFQ / Product</th>
                  <th className="px-4 py-3.5 font-semibold">Supplier</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Unit Cost</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Freight + Tax + Local</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Landed Cost</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E283A]">
                {supplierQuotes.map((q) => (
                  <tr key={q.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-mono text-[11px] text-[#2E8BFF]">{q.referenceNumber}</div>
                      <div className="font-semibold text-[#F3EDE0]">{q.productName}</div>
                    </td>
                    <td className="px-4 py-3.5 text-[#C7D0DE]">
                      <div>{q.supplierName}</div>
                      <div className="text-[11px] text-[#6D7A90]">MOQ {q.moq} · {q.leadTimeDays}d</div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#C7D0DE]">
                      {formatUgx(q.unitCostUgx)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#9AA5B8]">
                      {formatUgx(q.freightCostUgx + q.customsTaxUgx + q.localDeliveryUgx)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-bold tabular-nums text-[#F3EDE0]">
                      {formatUgx(q.landedUnitCostUgx)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono uppercase text-[11px] text-[#B88B58]">
                      {q.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : tab === 'finance' ? (
        !isAdmin ? (
          <div className="bento-card p-10 text-center space-y-2">
            <Lock className="mx-auto h-6 w-6 text-[#B88B58]" />
            <p className="text-sm font-semibold text-[#F3EDE0]">Administrator access required</p>
            <p className="text-xs text-[#9AA5B8]">
              Expenses, COGS, and P&amp;L financial reports are restricted to Admin and Super Admin roles.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {pnl && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Confirmed Revenue', val: formatUgx(pnl.confirmedRevenueUgx), sub: `Collected ${formatUgx(pnl.collectedPaymentsUgx)}` },
                  { label: 'Estimated COGS', val: formatUgx(pnl.estimatedCogsUgx), sub: `Gross margin ${pnl.grossMarginPct}%` },
                  { label: 'Operating Expenses', val: formatUgx(pnl.totalExpensesUgx), sub: `${expenses.length} recorded` },
                  {
                    label: 'Net Operating Profit',
                    val: formatUgx(pnl.netOperatingProfitUgx),
                    sub: `Receivables ${formatUgx(pnl.outstandingReceivablesUgx)}`,
                    accent: pnl.netOperatingProfitUgx >= 0 ? 'text-[#2E8BFF]' : 'text-[#E7C9A4]',
                  },
                ].map((k) => (
                  <div key={k.label} className="bento-card p-5 space-y-1">
                    <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">{k.label}</p>
                    <p className={`font-display text-xl font-bold tabular-nums ${k.accent || 'text-[#F3EDE0]'}`}>{k.val}</p>
                    <p className="font-mono text-[11px] text-[#6D7A90] tabular-nums">{k.sub}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="bento-card overflow-x-auto">
              {expenses.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <p className="text-sm font-semibold text-[#F3EDE0]">No expenses recorded yet</p>
                  <p className="text-xs text-[#9AA5B8]">
                    Record procurement, freight, customs, delivery, marketing, or operational expenses to track true net profit.
                  </p>
                </div>
              ) : (
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-[#1E283A] bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
                    <tr>
                      <th className="px-5 py-3.5 font-semibold">Expense / ID</th>
                      <th className="px-4 py-3.5 font-semibold">Category</th>
                      <th className="px-4 py-3.5 font-semibold">Method / Ref</th>
                      <th className="px-4 py-3.5 font-semibold text-right">Amount</th>
                      <th className="px-5 py-3.5 font-semibold text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E283A]">
                    {expenses.map((ex) => (
                      <tr key={ex.id}>
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-[#F3EDE0]">{ex.title}</div>
                          <div className="font-mono text-[10px] text-[#6D7A90]">
                            {ex.id} {ex.orderId ? `· Order ${ex.orderId.slice(0, 8)}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-[#B88B58]">{EXPENSE_LABELS[ex.category]}</td>
                        <td className="px-4 py-3.5 text-[#9AA5B8]">
                          {ex.paymentMethod || '—'} {ex.reference ? `· ${ex.reference}` : ''}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-bold tabular-nums text-[#F3EDE0]">
                          {formatUgx(ex.amountUgx)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-[11px] text-[#6D7A90]">
                          {formatRelativeTime(ex.incurredDate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )
      ) : (
        <div className="bento-card overflow-x-auto">
          {claims.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F3EDE0]">No warranty or service tickets</p>
              <p className="text-xs text-[#9AA5B8]">
                Track warranty repairs, customer complaints, maintenance, and returns linked directly to orders and serial numbers.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="border-b border-[#1E283A] bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Ticket / Customer</th>
                  <th className="px-4 py-3.5 font-semibold">Type &amp; Product</th>
                  <th className="px-4 py-3.5 font-semibold">Issue</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E283A]">
                {claims.map((cl) => (
                  <tr key={cl.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-mono text-[11px] text-[#2E8BFF]">{cl.ticketNumber}</div>
                      <div className="font-semibold text-[#F3EDE0]">{cl.customerName}</div>
                    </td>
                    <td className="px-4 py-3.5 text-[#C7D0DE]">
                      <div className="uppercase font-mono text-[10px] text-[#B88B58]">{cl.type}</div>
                      <div>{cl.productName || '—'} {cl.serialNumber ? `(${cl.serialNumber})` : ''}</div>
                    </td>
                    <td className="px-4 py-3.5 text-[#9AA5B8] max-w-xs">{cl.issueSummary}</td>
                    <td className="px-5 py-3.5 text-right">
                      <select
                        value={cl.status}
                        onChange={(e) => void handleClaimStatus(cl, e.target.value as WarrantyStatus)}
                        className="rounded-lg border border-[#233046] bg-[#0A0D12] px-2.5 py-1.5 text-[11px] font-semibold text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
                      >
                        {(['open', 'inspecting', 'repairing', 'resolved', 'closed'] as WarrantyStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {WARRANTY_STATUS_LABEL[st]}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Traceability Drawer */}
      {traceOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#04060A]/75 backdrop-blur-xs"
          onClick={() => setTraceOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-lg flex-col border-l border-[#1E283A] bg-[#0D1119] p-6 text-[#F3EDE0] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[#1E283A] pb-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#B88B58]">End-to-End Traceability</p>
                <h3 className="font-display text-lg font-bold">Record Journey</h3>
              </div>
              <button type="button" onClick={() => setTraceOpen(false)} className="text-[#9AA5B8] hover:text-[#F3EDE0]">
                <X className="h-5 w-5" />
              </button>
            </div>
            {traceLoading ? (
              <p className="py-8 text-xs text-[#9AA5B8]">Loading linked records...</p>
            ) : traceData ? (
              <div className="mt-5 space-y-5 text-xs">
                <section className="rounded-xl border border-[#1E283A] bg-[#111620] p-4 space-y-1">
                  <div className="font-mono text-[10px] uppercase text-[#2E8BFF]">1. Origin Lead</div>
                  {traceData.lead ? (
                    <>
                      <div className="font-semibold">{traceData.lead.companyName} ({traceData.lead.stage})</div>
                      <div className="text-[#9AA5B8]">{traceData.lead.logs.length} outreach log(s) · ID: {traceData.lead.id}</div>
                    </>
                  ) : (
                    <div className="text-[#6D7A90]">No linked origin lead (created directly).</div>
                  )}
                </section>
                <section className="rounded-xl border border-[#1E283A] bg-[#111620] p-4 space-y-1">
                  <div className="font-mono text-[10px] uppercase text-[#2E8BFF]">2. Customer Account</div>
                  {traceData.customer ? (
                    <>
                      <div className="font-semibold">{traceData.customer.companyName}</div>
                      <div className="text-[#9AA5B8]">ID: {traceData.customer.id}</div>
                    </>
                  ) : (
                    <div className="text-[#6D7A90]">Not yet converted to customer.</div>
                  )}
                </section>
                <section className="rounded-xl border border-[#1E283A] bg-[#111620] p-4 space-y-2">
                  <div className="font-mono text-[10px] uppercase text-[#2E8BFF]">3. Quotes, Orders &amp; Payments ({traceData.orders.length})</div>
                  {traceData.orders.length === 0 ? (
                    <div className="text-[#6D7A90]">No orders or quotations linked yet.</div>
                  ) : (
                    traceData.orders.map((o) => (
                      <div key={o.id} className="border-t border-[#1E283A] pt-2">
                        <div className="flex justify-between font-semibold">
                          <span>{o.orderNumber} · {o.productName}</span>
                          <span className="font-mono tabular-nums">{formatUgx(o.quantity * o.unitPriceUgx + o.deliveryFeeUgx)}</span>
                        </div>
                        <div className="text-[#9AA5B8]">Status: {o.status} · Paid: {formatUgx(o.amountPaidUgx)} · Delivery: {o.deliveryStatus}</div>
                      </div>
                    ))
                  )}
                </section>
                <section className="rounded-xl border border-[#1E283A] bg-[#111620] p-4 space-y-2">
                  <div className="font-mono text-[10px] uppercase text-[#2E8BFF]">4. Linked Expenses ({traceData.expenses.length})</div>
                  {traceData.expenses.length === 0 ? (
                    <div className="text-[#6D7A90]">No expenses linked to these orders.</div>
                  ) : (
                    traceData.expenses.map((ex) => (
                      <div key={ex.id} className="flex justify-between">
                        <span>{ex.title} ({ex.category})</span>
                        <span className="font-mono tabular-nums">{formatUgx(ex.amountUgx)}</span>
                      </div>
                    ))
                  )}
                </section>
                <section className="rounded-xl border border-[#1E283A] bg-[#111620] p-4 space-y-2">
                  <div className="font-mono text-[10px] uppercase text-[#2E8BFF]">5. Warranty &amp; After-Sales ({traceData.warrantyClaims.length})</div>
                  {traceData.warrantyClaims.length === 0 ? (
                    <div className="text-[#6D7A90]">No warranty or complaint tickets recorded.</div>
                  ) : (
                    traceData.warrantyClaims.map((w) => (
                      <div key={w.id}>
                        <span className="font-mono text-[#B88B58]">{w.ticketNumber}</span> · {w.type} ({w.status}) — {w.issueSummary}
                      </div>
                    ))
                  )}
                </section>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Add Customer Modal */}
      {addCustomerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs" onClick={() => setAddCustomerOpen(false)}>
          <div className="bento-card w-full max-w-lg p-6 text-[#F3EDE0]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold">New customer</h3>
              <button type="button" onClick={() => setAddCustomerOpen(false)} className="text-[#9AA5B8]"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleCreateCustomer} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Company name</label>
                  <input required value={cusForm.companyName} onChange={(e) => setCusForm({ ...cusForm, companyName: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Decision-maker</label>
                  <input value={cusForm.contactName} onChange={(e) => setCusForm({ ...cusForm, contactName: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Phone / WhatsApp</label>
                  <input value={cusForm.phone} onChange={(e) => setCusForm({ ...cusForm, phone: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Email</label>
                  <input type="email" value={cusForm.email} onChange={(e) => setCusForm({ ...cusForm, email: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Location</label>
                  <input value={cusForm.location} onChange={(e) => setCusForm({ ...cusForm, location: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">TIN / Tax ID</label>
                  <input value={cusForm.taxId} onChange={(e) => setCusForm({ ...cusForm, taxId: e.target.value })} className={INPUT} />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddCustomerOpen(false)} className="px-4 py-2 text-xs text-[#9AA5B8]">Cancel</button>
                <button type="submit" className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E]">Save customer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Supplier Modal */}
      {addSupplierOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs" onClick={() => setAddSupplierOpen(false)}>
          <div className="bento-card w-full max-w-lg p-6 text-[#F3EDE0]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold">Add supplier</h3>
              <button type="button" onClick={() => setAddSupplierOpen(false)} className="text-[#9AA5B8]"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleCreateSupplier} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Supplier name</label>
                  <input required value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Contact person</label>
                  <input value={supForm.contactPerson} onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Phone / WeChat / WhatsApp</label>
                  <input value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Country</label>
                  <input value={supForm.country} onChange={(e) => setSupForm({ ...supForm, country: e.target.value })} className={INPUT} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Lead time (days)</label>
                  <input type="number" min="0" value={supForm.leadTimeDays} onChange={(e) => setSupForm({ ...supForm, leadTimeDays: e.target.value })} className={`${INPUT} font-mono`} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Verification</label>
                  <select value={supForm.verification} onChange={(e) => setSupForm({ ...supForm, verification: e.target.value as SupplierVerificationStatus })} className={INPUT}>
                    <option value="unverified">Unverified</option>
                    <option value="pending">Pending review</option>
                    <option value="verified">Verified</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddSupplierOpen(false)} className="px-4 py-2 text-xs text-[#9AA5B8]">Cancel</button>
                <button type="submit" className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E]">Save supplier</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Supplier Quote Modal */}
      {addQuoteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs" onClick={() => setAddQuoteOpen(false)}>
          <div className="bento-card w-full max-w-lg p-6 text-[#F3EDE0]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold">Log supplier quotation</h3>
              <button type="button" onClick={() => setAddQuoteOpen(false)} className="text-[#9AA5B8]"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleCreateSupplierQuote} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Supplier</label>
                  {suppliers.length > 0 ? (
                    <select value={sqForm.supplierId} onChange={(e) => setSqForm({ ...sqForm, supplierId: e.target.value })} className={INPUT}>
                      <option value="">Enter manually below</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  ) : (
                    <input required value={sqForm.supplierName} onChange={(e) => setSqForm({ ...sqForm, supplierName: e.target.value })} className={INPUT} placeholder="Supplier company" />
                  )}
                </div>
                {suppliers.length > 0 && !sqForm.supplierId && (
                  <div>
                    <label className="text-xs font-semibold text-[#C7D0DE]">Supplier name</label>
                    <input required value={sqForm.supplierName} onChange={(e) => setSqForm({ ...sqForm, supplierName: e.target.value })} className={INPUT} />
                  </div>
                )}
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Product</label>
                  <select value={sqForm.productId} onChange={(e) => setSqForm({ ...sqForm, productId: e.target.value })} className={INPUT}>
                    <option value="">Custom item</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Unit cost (UGX)</label>
                  <input type="number" min="0" value={sqForm.unitCostUgx} onChange={(e) => setSqForm({ ...sqForm, unitCostUgx: e.target.value })} className={`${INPUT} font-mono`} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Freight / unit (UGX)</label>
                  <input type="number" min="0" value={sqForm.freightCostUgx} onChange={(e) => setSqForm({ ...sqForm, freightCostUgx: e.target.value })} className={`${INPUT} font-mono`} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Customs tax / unit (UGX)</label>
                  <input type="number" min="0" value={sqForm.customsTaxUgx} onChange={(e) => setSqForm({ ...sqForm, customsTaxUgx: e.target.value })} className={`${INPUT} font-mono`} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Local delivery / unit (UGX)</label>
                  <input type="number" min="0" value={sqForm.localDeliveryUgx} onChange={(e) => setSqForm({ ...sqForm, localDeliveryUgx: e.target.value })} className={`${INPUT} font-mono`} />
                </div>
              </div>
              <div className="rounded-xl border border-[#1E283A] bg-[#0A0D12] px-4 py-2.5 flex items-center justify-between text-xs">
                <span className="text-[#9AA5B8]">Auto-calculated landed unit cost</span>
                <span className="font-mono font-bold tabular-nums text-[#2E8BFF]">{formatUgx(computedLanded)}</span>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddQuoteOpen(false)} className="px-4 py-2 text-xs text-[#9AA5B8]">Cancel</button>
                <button type="submit" className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E]">Save quotation</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Expense Modal */}
      {addExpenseOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs" onClick={() => setAddExpenseOpen(false)}>
          <div className="bento-card w-full max-w-md p-6 text-[#F3EDE0]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold">Record expense</h3>
              <button type="button" onClick={() => setAddExpenseOpen(false)} className="text-[#9AA5B8]"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleCreateExpense} className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-[#C7D0DE]">Description</label>
                <input required value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className={INPUT} placeholder="e.g. Air freight deposit" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Category</label>
                  <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value as ExpenseCategory })} className={INPUT}>
                    {(Object.keys(EXPENSE_LABELS) as ExpenseCategory[]).map((cat) => (
                      <option key={cat} value={cat}>{EXPENSE_LABELS[cat]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Amount (UGX)</label>
                  <input required type="number" min="1" value={expForm.amountUgx} onChange={(e) => setExpForm({ ...expForm, amountUgx: e.target.value })} className={`${INPUT} font-mono`} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Link to order</label>
                  <select value={expForm.orderId} onChange={(e) => setExpForm({ ...expForm, orderId: e.target.value })} className={INPUT}>
                    <option value="">General expense</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>{o.orderNumber} — {o.customerName}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Reference</label>
                  <input value={expForm.reference} onChange={(e) => setExpForm({ ...expForm, reference: e.target.value })} className={INPUT} />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddExpenseOpen(false)} className="px-4 py-2 text-xs text-[#9AA5B8]">Cancel</button>
                <button type="submit" className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E]">Record expense</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Warranty Claim Modal */}
      {addClaimOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs" onClick={() => setAddClaimOpen(false)}>
          <div className="bento-card w-full max-w-md p-6 text-[#F3EDE0]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold">Open warranty / service ticket</h3>
              <button type="button" onClick={() => setAddClaimOpen(false)} className="text-[#9AA5B8]"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleCreateClaim} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Type</label>
                  <select value={claimForm.type} onChange={(e) => setClaimForm({ ...claimForm, type: e.target.value as WarrantyType })} className={INPUT}>
                    <option value="warranty">Warranty</option>
                    <option value="complaint">Complaint</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="return">Return</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Serial number</label>
                  <input value={claimForm.serialNumber} onChange={(e) => setClaimForm({ ...claimForm, serialNumber: e.target.value })} className={`${INPUT} font-mono`} />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#C7D0DE]">Customer</label>
                {customers.length > 0 ? (
                  <select value={claimForm.customerId} onChange={(e) => setClaimForm({ ...claimForm, customerId: e.target.value })} className={INPUT}>
                    <option value="">Enter manually below</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.companyName}</option>
                    ))}
                  </select>
                ) : (
                  <input required value={claimForm.customerName} onChange={(e) => setClaimForm({ ...claimForm, customerName: e.target.value })} className={INPUT} />
                )}
              </div>
              {customers.length > 0 && !claimForm.customerId && (
                <div>
                  <label className="text-xs font-semibold text-[#C7D0DE]">Customer name</label>
                  <input required value={claimForm.customerName} onChange={(e) => setClaimForm({ ...claimForm, customerName: e.target.value })} className={INPUT} />
                </div>
              )}
              <div>
                <label className="text-xs font-semibold text-[#C7D0DE]">Linked order</label>
                <select value={claimForm.orderId} onChange={(e) => setClaimForm({ ...claimForm, orderId: e.target.value })} className={INPUT}>
                  <option value="">None</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>{o.orderNumber} — {o.productName}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#C7D0DE]">Issue summary</label>
                <textarea required rows={3} value={claimForm.issueSummary} onChange={(e) => setClaimForm({ ...claimForm, issueSummary: e.target.value })} className={INPUT} placeholder="Describe the fault, complaint, or requested maintenance..." />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddClaimOpen(false)} className="px-4 py-2 text-xs text-[#9AA5B8]">Cancel</button>
                <button type="submit" className="rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E]">Create ticket</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
