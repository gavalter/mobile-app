import { useState, type ChangeEvent } from 'react';
import { Upload, X, CheckCircle2 } from 'lucide-react';
import { autoMapCsvHeaders, mapRowsToLeads, parseCsvText, type LeadFieldKey } from '../lib/csv';
import { api } from '../lib/api';

const FIELD_LABELS: Array<{ key: LeadFieldKey; label: string }> = [
  { key: 'companyName', label: 'Company name' },
  { key: 'contactName', label: 'Contact person' },
  { key: 'phone', label: 'Phone / WhatsApp' },
  { key: 'email', label: 'Email' },
  { key: 'location', label: 'Location' },
  { key: 'industry', label: 'Industry' },
  { key: 'source', label: 'Lead source' },
  { key: 'stage', label: 'Stage' },
  { key: 'productInterest', label: 'Product interest' },
  { key: 'estimatedValueUgx', label: 'Estimated value (UGX)' },
  { key: 'nextFollowUpAt', label: 'Next follow-up' },
  { key: 'notes', label: 'Notes' },
];

interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void>;
}

export function CsvImportModal({ open, onClose, onImported }: CsvImportModalProps) {
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<LeadFieldKey, number> | null>(null);
  const [fileName, setFileName] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    importedCount: number;
    skippedDuplicates: number;
    skippedEmpty: number;
  } | null>(null);

  if (!open) return null;

  const reset = () => {
    setRawHeaders([]);
    setRawRows([]);
    setMapping(null);
    setFileName('');
    setError(null);
    setResult(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const processCsv = (text: string, name: string) => {
    setError(null);
    setResult(null);
    const parsed = parseCsvText(text);
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      setError('This CSV appears empty. Include a header row and at least one lead row.');
      return;
    }
    if (parsed.rows.length > 500) {
      setError('Please split large lists into batches of up to 500 rows.');
      return;
    }
    setRawHeaders(parsed.headers);
    setRawRows(parsed.rows);
    setMapping(autoMapCsvHeaders(parsed.headers));
    setFileName(name);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('File is too large. Please keep CSV uploads under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      processCsv(String(reader.result || ''), file.name);
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (!mapping || rawRows.length === 0) return;
    if (mapping.companyName === -1 && mapping.contactName === -1) {
      setError('Map at least the Company name or Contact person column before importing.');
      return;
    }
    setImporting(true);
    setError(null);
    try {
      const mapped = mapRowsToLeads(rawRows, mapping);
      const summary = await api.importLeads(mapped, skipDuplicates);
      setResult(summary);
      await onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-import-title"
      onClick={handleClose}
    >
      <div
        className="bento-card w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 text-[#F3EDE0]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="csv-import-title" className="font-display text-lg font-bold">
              Import leads from CSV
            </h3>
            <p className="mt-0.5 text-xs text-[#9AA5B8]">
              Upload a spreadsheet (.csv) and confirm how columns map to your CRM fields.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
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

        {result ? (
          <div className="mt-6 rounded-xl border border-[#1E283A] bg-[#0A0D12] p-6 text-center">
            <CheckCircle2 className="mx-auto h-9 w-9 text-[#2E8BFF]" />
            <h4 className="mt-3 font-display text-base font-bold text-[#F3EDE0]">
              Import complete
            </h4>
            <p className="mt-2 text-sm text-[#9AA5B8]">
              Added <strong className="text-[#F3EDE0]">{result.importedCount}</strong> leads
              {result.skippedDuplicates > 0 ? ` · Skipped ${result.skippedDuplicates} duplicates` : ''}
              {result.skippedEmpty > 0 ? ` · Skipped ${result.skippedEmpty} blank rows` : ''}
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="mt-5 min-h-[42px] rounded-xl bg-[#2E8BFF] px-6 py-2.5 text-sm font-bold text-[#07101E] hover:bg-[#4C9DFF]"
            >
              View leads
            </button>
          </div>
        ) : !mapping ? (
          <div className="mt-6 space-y-4">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#2A3852] bg-[#0A0D12] px-6 py-12 text-center transition-colors hover:border-[#2E8BFF] hover:bg-[#111620]">
              <Upload className="h-8 w-8 text-[#2E8BFF]" />
              <span className="mt-3 font-display text-sm font-bold text-[#F3EDE0]">
                Choose a CSV file
              </span>
              <span className="mt-1 text-xs text-[#9AA5B8]">
                Up to 500 rows · Headers auto-detected (Company, Contact, Phone, Email, Location...)
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="flex items-center justify-between text-xs text-[#9AA5B8]">
              <span>
                <strong className="text-[#F3EDE0]">{fileName}</strong> · {rawRows.length} rows detected
              </span>
              <button
                type="button"
                onClick={reset}
                className="font-semibold text-[#2E8BFF] hover:underline"
              >
                Choose another file
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {FIELD_LABELS.map(({ key, label }) => (
                <div key={key}>
                  <label htmlFor={`map-${key}`} className="block text-[11px] font-semibold text-[#9AA5B8]">
                    {label}
                  </label>
                  <select
                    id={`map-${key}`}
                    value={mapping[key]}
                    onChange={(e) =>
                      setMapping((prev) =>
                        prev ? { ...prev, [key]: Number(e.target.value) } : prev
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-3 py-2 text-xs text-[#F3EDE0] focus:border-[#2E8BFF] focus:outline-none"
                  >
                    <option value={-1}>— Skip —</option>
                    {rawHeaders.map((h, i) => (
                      <option key={`${h}-${i}`} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[#C7D0DE]">
              <input
                type="checkbox"
                checked={skipDuplicates}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
                className="h-4 w-4 rounded accent-[#2E8BFF]"
              />
              <span>Skip rows matching an existing phone, email, or company &amp; contact</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1E283A]">
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[42px] rounded-xl px-4 py-2 text-xs font-semibold text-[#9AA5B8] hover:bg-[#161D2B]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleImport()}
                className="min-h-[42px] rounded-xl bg-[#2E8BFF] px-5 py-2 text-xs font-bold text-[#07101E] hover:bg-[#4C9DFF] disabled:opacity-60"
              >
                {importing ? 'Importing...' : `Import ${rawRows.length} rows`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
