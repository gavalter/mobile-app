import { useState, useEffect, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Lead, LeadStage } from '../types';
import { LEAD_STAGES, STAGE_META, toDateInputValue } from '../lib/format';
import { api } from '../lib/api';

interface LeadFormModalProps {
  open: boolean;
  editingLead?: Lead | null;
  onClose: () => void;
  onSaved: (lead: Lead) => Promise<void>;
}

const INPUT_CLASS =
  'mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none';

export function LeadFormModal({ open, editingLead, onClose, onSaved }: LeadFormModalProps) {
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [location, setLocation] = useState('');
  const [industry, setIndustry] = useState('');
  const [source, setSource] = useState('Manual entry');
  const [stage, setStage] = useState<LeadStage>('new');
  const [productInterest, setProductInterest] = useState('Handheld Inkjet Batch Printer');
  const [estimatedValueUgx, setEstimatedValueUgx] = useState('0');
  const [nextFollowUpAt, setNextFollowUpAt] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingLead) {
      setCompanyName(editingLead.companyName);
      setContactName(editingLead.contactName);
      setPhone(editingLead.phone);
      setEmail(editingLead.email);
      setLocation(editingLead.location);
      setIndustry(editingLead.industry);
      setSource(editingLead.source || 'Manual entry');
      setStage(editingLead.stage);
      setProductInterest(editingLead.productInterest || 'Handheld Inkjet Batch Printer');
      setEstimatedValueUgx(String(editingLead.estimatedValueUgx || 0));
      setNextFollowUpAt(toDateInputValue(editingLead.nextFollowUpAt));
      setNotes(editingLead.notes);
    } else {
      setCompanyName('');
      setContactName('');
      setPhone('');
      setEmail('');
      setLocation('');
      setIndustry('');
      setSource('Manual entry');
      setStage('new');
      setProductInterest('Handheld Inkjet Batch Printer');
      setEstimatedValueUgx('0');
      setNextFollowUpAt('');
      setNotes('');
    }
    setError(null);
  }, [open, editingLead]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!companyName.trim() && !contactName.trim()) {
      setError('Enter a company name or contact name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        companyName: companyName.trim(),
        contactName: contactName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        location: location.trim(),
        industry: industry.trim(),
        source: source.trim() || 'Manual entry',
        stage,
        productInterest: productInterest.trim() || 'Handheld Inkjet Batch Printer',
        estimatedValueUgx: Number(estimatedValueUgx) || 0,
        nextFollowUpAt: nextFollowUpAt ? new Date(`${nextFollowUpAt}T09:00:00`).toISOString() : null,
        notes: notes.trim(),
      };
      const result = editingLead
        ? await api.updateLead(editingLead.id, payload)
        : await api.createLead(payload);
      await onSaved(result.lead);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save lead.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lead-form-title"
      onClick={onClose}
    >
      <div
        className="bento-card w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 text-[#F3EDE0]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="lead-form-title" className="font-display text-lg font-bold">
              {editingLead ? 'Edit lead' : 'Add new lead'}
            </h3>
            <p className="mt-0.5 text-xs text-[#9AA5B8]">
              Record a manufacturer or distributor contact in Uganda.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-[#B88B58]/50 bg-[#1B1712] px-3.5 py-2.5 text-xs font-medium text-[#E7C9A4]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lead-company" className="block text-xs font-semibold text-[#C7D0DE]">
                Company name
              </label>
              <input
                id="lead-company"
                type="text"
                required={!contactName.trim()}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Namanve Beverages Ltd"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="lead-contact" className="block text-xs font-semibold text-[#C7D0DE]">
                Contact person
              </label>
              <input
                id="lead-contact"
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Operations manager name"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lead-phone" className="block text-xs font-semibold text-[#C7D0DE]">
                Phone / WhatsApp
              </label>
              <input
                id="lead-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+256 7XX XXX XXX"
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="lead-email" className="block text-xs font-semibold text-[#C7D0DE]">
                Email
              </label>
              <input
                id="lead-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contact@company.co.ug"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lead-location" className="block text-xs font-semibold text-[#C7D0DE]">
                Location
              </label>
              <input
                id="lead-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Kampala, Jinja, Wakiso..."
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="lead-industry" className="block text-xs font-semibold text-[#C7D0DE]">
                Industry
              </label>
              <input
                id="lead-industry"
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="Food, cosmetics, water, pharma..."
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="lead-stage" className="block text-xs font-semibold text-[#C7D0DE]">
                Stage
              </label>
              <select
                id="lead-stage"
                value={stage}
                onChange={(e) => setStage(e.target.value as LeadStage)}
                className={INPUT_CLASS}
              >
                {LEAD_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {STAGE_META[s].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="lead-value" className="block text-xs font-semibold text-[#C7D0DE]">
                Estimated value (UGX)
              </label>
              <input
                id="lead-value"
                type="number"
                min="0"
                step="1000"
                value={estimatedValueUgx}
                onChange={(e) => setEstimatedValueUgx(e.target.value)}
                className={`${INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="lead-followup" className="block text-xs font-semibold text-[#C7D0DE]">
                Next follow-up
              </label>
              <input
                id="lead-followup"
                type="date"
                value={nextFollowUpAt}
                onChange={(e) => setNextFollowUpAt(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lead-product" className="block text-xs font-semibold text-[#C7D0DE]">
                Product interest
              </label>
              <input
                id="lead-product"
                type="text"
                value={productInterest}
                onChange={(e) => setProductInterest(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="lead-source" className="block text-xs font-semibold text-[#C7D0DE]">
                Lead source
              </label>
              <input
                id="lead-source"
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="Walk-in, WhatsApp, Referral, Maps..."
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label htmlFor="lead-notes" className="block text-xs font-semibold text-[#C7D0DE]">
              Notes
            </label>
            <textarea
              id="lead-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Packaging format, batch volume, decision timeline..."
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl px-4 py-2 text-xs font-semibold text-[#9AA5B8] hover:bg-[#161D2B]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingLead ? 'Save changes' : 'Add lead'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
