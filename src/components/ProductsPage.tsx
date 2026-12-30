import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Edit3, Trash2, Package, X, ShieldCheck, CheckCircle2, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api';
import { formatUgx } from '../lib/format';
import type { AuthUser, Product, SupplierVerificationStatus } from '../types';

interface ProductsPageProps {
  user: AuthUser;
  onRefreshOverview: () => Promise<void>;
  onApprovalQueued: () => void;
}

const INPUT =
  'mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none';

export function ProductsPage({ user, onRefreshOverview, onApprovalQueued }: ProductsPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [proposeOnly, setProposeOnly] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('Coding & Marking');
  const [unitPrice, setUnitPrice] = useState('0');
  const [supplierCost, setSupplierCost] = useState('0');
  const [deliveryCost, setDeliveryCost] = useState('0');
  const [supplierName, setSupplierName] = useState('');
  const [verification, setVerification] = useState<SupplierVerificationStatus>('unverified');
  const [notes, setNotes] = useState('');

  const isAdmin = user.role === 'admin' || user.role === 'super_admin';

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getProducts();
      setProducts(res.products);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load products.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setProposeOnly(false);
    setName('');
    setSku('');
    setCategory('Coding & Marking');
    setUnitPrice('0');
    setSupplierCost('0');
    setDeliveryCost('0');
    setSupplierName('');
    setVerification('unverified');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (p: Product, asProposal = false) => {
    setEditing(p);
    setProposeOnly(asProposal || !isAdmin);
    setName(p.name);
    setSku(p.sku);
    setCategory(p.category || 'Industrial Equipment');
    setUnitPrice(String(p.unitPriceUgx));
    setSupplierCost(String(p.supplierCostUgx));
    setDeliveryCost(String(p.deliveryCostUgx));
    setSupplierName(p.supplierName || '');
    setVerification(p.supplierVerification);
    setNotes(p.notes || '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (editing && proposeOnly) {
        await api.createApproval({
          actionType: 'update_product_price',
          title: `Price update for ${editing.name}`,
          summary: `Proposed selling price ${formatUgx(Number(unitPrice) || 0)}, supplier cost ${formatUgx(Number(supplierCost) || 0)}, delivery ${formatUgx(Number(deliveryCost) || 0)}.`,
          source: 'user',
          payload: {
            productId: editing.id,
            productName: editing.name,
            previousUnitPriceUgx: editing.unitPriceUgx,
            unitPriceUgx: Number(unitPrice) || 0,
            supplierCostUgx: Number(supplierCost) || 0,
            deliveryCostUgx: Number(deliveryCost) || 0,
          },
        });
        setNotice(`Price change proposal for ${editing.name} sent to Approval Queue.`);
        onApprovalQueued();
      } else if (editing) {
        await api.updateProduct(editing.id, {
          unitPriceUgx: Number(unitPrice) || 0,
          supplierCostUgx: Number(supplierCost) || 0,
          deliveryCostUgx: Number(deliveryCost) || 0,
          supplierName: supplierName.trim(),
          supplierVerification: verification,
          notes: notes.trim(),
        });
        setNotice(`Updated ${editing.name}.`);
      } else {
        await api.createProduct({
          name: name.trim(),
          sku: sku.trim().toUpperCase(),
          category: category.trim(),
          unitPriceUgx: Number(unitPrice) || 0,
          supplierCostUgx: Number(supplierCost) || 0,
          deliveryCostUgx: Number(deliveryCost) || 0,
          supplierName: supplierName.trim(),
          supplierVerification: verification,
          notes: notes.trim(),
        });
        setNotice(`Added ${name.trim()} to catalog.`);
      }
      setModalOpen(false);
      await load();
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Product) => {
    if (!isAdmin) return;
    setError(null);
    try {
      await api.deleteProduct(p.id);
      setNotice(`Removed ${p.name}.`);
      await load();
      await onRefreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete product.');
    }
  };

  const pricedCount = products.filter((p) => p.unitPriceUgx > 0 && p.supplierCostUgx > 0).length;
  const verifiedCount = products.filter((p) => p.supplierVerification === 'verified').length;

  return (
    <div className="space-y-6">
      {/* Header + Stats */}
      <div className="bento-card p-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
            Equipment &amp; Suppliers
          </p>
          <h2 className="font-display text-2xl font-bold text-[#F3EDE0]">Products catalog</h2>
          <p className="text-xs text-[#9AA5B8]">
            Manage SKUs, supplier verification, landed costs, and unit margins in UGX.
            {!isAdmin && ' Price updates require Admin approval.'}
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF]"
          >
            <Plus className="h-4 w-4" />
            <span>Add product</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bento-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Catalog SKUs</p>
          <p className="mt-2 font-display text-2xl font-bold text-[#F3EDE0] tabular-nums">{products.length}</p>
        </div>
        <div className="bento-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Priced with Margin</p>
          <p className="mt-2 font-display text-2xl font-bold text-[#2E8BFF] tabular-nums">{pricedCount}</p>
        </div>
        <div className="bento-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#9AA5B8]">Verified Suppliers</p>
          <p className="mt-2 font-display text-2xl font-bold text-[#B88B58] tabular-nums">{verifiedCount}</p>
        </div>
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
        <div className="bento-card h-56 animate-pulse" />
      ) : (
        <div className="bento-card overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-[#1E283A] bg-[#0D1119] uppercase tracking-wider text-[#9AA5B8]">
              <tr>
                <th className="px-6 py-3.5 font-semibold">Product</th>
                <th className="px-4 py-3.5 font-semibold">Supplier</th>
                <th className="px-4 py-3.5 font-semibold text-right">Selling Price</th>
                <th className="px-4 py-3.5 font-semibold text-right">Landed Cost</th>
                <th className="px-4 py-3.5 font-semibold text-right">Profit / Margin</th>
                <th className="px-6 py-3.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E283A]">
              {products.map((p) => {
                const landed = p.supplierCostUgx + p.deliveryCostUgx;
                const profit = p.unitPriceUgx - landed;
                const complete = p.unitPriceUgx > 0 && p.supplierCostUgx > 0;
                const margin = p.unitPriceUgx > 0 ? Math.round((profit / p.unitPriceUgx) * 1000) / 10 : null;
                return (
                  <tr key={p.id} className="hover:bg-[#161D2B]/60">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#233046] bg-[#0A0D12] text-[#2E8BFF]">
                          <Package className="h-4 w-4" />
                        </div>
                        <div>
                          <div className="font-semibold text-[#F3EDE0] text-sm">{p.name}</div>
                          <div className="font-mono text-[11px] text-[#6D7A90]">
                            {p.sku} · {p.category}
                            {p.isLeadProduct ? ' · Lead SKU' : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-[#C7D0DE]">{p.supplierName || 'Not assigned'}</div>
                      <div className={`text-[11px] capitalize ${p.supplierVerification === 'verified' ? 'text-[#2E8BFF]' : 'text-[#B88B58]'}`}>
                        {p.supplierVerification}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right font-mono tabular-nums text-[#F3EDE0]">
                      {p.unitPriceUgx > 0 ? formatUgx(p.unitPriceUgx) : 'Not set'}
                    </td>
                    <td className="px-4 py-4 text-right font-mono tabular-nums text-[#9AA5B8]">
                      {landed > 0 ? formatUgx(landed) : 'Not set'}
                    </td>
                    <td className="px-4 py-4 text-right font-mono tabular-nums">
                      {complete && margin !== null ? (
                        <span className={profit >= 0 ? 'text-[#2E8BFF]' : 'text-[#B88B58]'}>
                          {formatUgx(profit)} ({margin}%)
                        </span>
                      ) : (
                        <span className="text-[#6D7A90]">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(p, !isAdmin)}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#233046] bg-[#161D2B] px-3 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>{isAdmin ? 'Edit' : 'Propose price'}</span>
                        </button>
                        {isAdmin && !p.isLeadProduct && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(p)}
                            aria-label={`Delete ${p.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9AA5B8] hover:bg-[#1B1712] hover:text-[#B88B58]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bento-card w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 text-[#F3EDE0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold">
                  {editing ? (proposeOnly ? 'Propose price change' : 'Edit product') : 'Add product'}
                </h3>
                <p className="mt-0.5 text-xs text-[#9AA5B8]">
                  {proposeOnly
                    ? 'Submitted to the Admin Approval Queue before any price changes take effect.'
                    : 'All costs are stored in UGX.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {!editing && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#C7D0DE]">Product name</label>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Continuous Band Sealer"
                        className={INPUT}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#C7D0DE]">SKU</label>
                      <input
                        required
                        value={sku}
                        onChange={(e) => setSku(e.target.value)}
                        placeholder="GVL-CBS-02"
                        className={`${INPUT} font-mono uppercase`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#C7D0DE]">Category</label>
                    <select value={category} onChange={(e) => setCategory(e.target.value)} className={INPUT}>
                      <option>Coding &amp; Marking</option>
                      <option>Sealing Equipment</option>
                      <option>Filling Machines</option>
                      <option>Packaging Supplies</option>
                      <option>Consumables &amp; Ink</option>
                    </select>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Selling price</label>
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
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Supplier cost</label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={supplierCost}
                    onChange={(e) => setSupplierCost(e.target.value)}
                    className={`${INPUT} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#C7D0DE]">Delivery cost</label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={deliveryCost}
                    onChange={(e) => setDeliveryCost(e.target.value)}
                    className={`${INPUT} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {!proposeOnly && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#C7D0DE]">Supplier name</label>
                      <input
                        value={supplierName}
                        onChange={(e) => setSupplierName(e.target.value)}
                        placeholder="Optional until verified"
                        className={INPUT}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#C7D0DE]">Verification</label>
                      <select
                        value={verification}
                        onChange={(e) => setVerification(e.target.value as SupplierVerificationStatus)}
                        className={INPUT}
                      >
                        <option value="unverified">Unverified</option>
                        <option value="pending">Pending review</option>
                        <option value="verified">Verified</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#C7D0DE]">Notes</label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className={INPUT}
                    />
                  </div>
                </>
              )}

              {proposeOnly && (
                <p className="flex items-center gap-2 text-xs text-[#9AA5B8]">
                  <ShieldCheck className="h-4 w-4 text-[#2E8BFF]" />
                  <span>An Admin must approve this proposal before prices change.</span>
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1E283A]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] rounded-xl px-4 text-xs font-semibold text-[#9AA5B8] hover:bg-[#161D2B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] rounded-xl bg-[#2E8BFF] px-5 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : proposeOnly ? 'Queue for approval' : 'Save product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
