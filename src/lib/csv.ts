import type { CsvImportLeadInput, Lead } from '../types';

export function parseCsvText(text: string): { headers: string[]; rows: string[][] } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  if (rows.length === 0) return { headers: [], rows: [] };
  const [headers, ...dataRows] = rows;
  return { headers: headers || [], rows: dataRows };
}

export type LeadFieldKey = keyof CsvImportLeadInput;

const HEADER_ALIASES: Record<LeadFieldKey, string[]> = {
  companyName: ['company', 'company name', 'business', 'business name', 'organization', 'factory', 'account'],
  contactName: ['contact', 'contact name', 'name', 'person', 'full name', 'owner', 'manager'],
  phone: ['phone', 'tel', 'telephone', 'mobile', 'whatsapp', 'number', 'phone number'],
  email: ['email', 'e-mail', 'mail', 'email address'],
  location: ['location', 'city', 'town', 'district', 'area', 'address', 'region'],
  industry: ['industry', 'sector', 'category', 'type', 'business type'],
  source: ['source', 'lead source', 'channel', 'origin'],
  stage: ['stage', 'status', 'pipeline stage'],
  productInterest: ['product', 'product interest', 'interest', 'equipment', 'machine'],
  estimatedValueUgx: ['value', 'estimated value', 'budget', 'amount', 'ugx', 'deal value'],
  nextFollowUpAt: ['follow up', 'followup', 'next follow up', 'next follow-up', 'due date', 'callback'],
  notes: ['notes', 'note', 'comments', 'comment', 'details', 'remarks'],
};

export function autoMapCsvHeaders(headers: string[]): Record<LeadFieldKey, number> {
  const mapping: Record<LeadFieldKey, number> = {
    companyName: -1,
    contactName: -1,
    phone: -1,
    email: -1,
    location: -1,
    industry: -1,
    source: -1,
    stage: -1,
    productInterest: -1,
    estimatedValueUgx: -1,
    nextFollowUpAt: -1,
    notes: -1,
  };

  const normalized = headers.map((h) => h.trim().toLowerCase().replace(/[_-]+/g, ' '));
  (Object.keys(HEADER_ALIASES) as LeadFieldKey[]).forEach((field) => {
    const aliases = HEADER_ALIASES[field];
    const exactIdx = normalized.findIndex((h) => aliases.includes(h));
    if (exactIdx !== -1) {
      mapping[field] = exactIdx;
      return;
    }
    const partialIdx = normalized.findIndex((h) => aliases.some((a) => h.includes(a)));
    if (partialIdx !== -1) {
      mapping[field] = partialIdx;
    }
  });

  return mapping;
}

export function mapRowsToLeads(
  rows: string[][],
  mapping: Record<LeadFieldKey, number>
): CsvImportLeadInput[] {
  const pick = (row: string[], idx: number): string => (idx >= 0 && idx < row.length ? row[idx] || '' : '');
  return rows.map((row) => ({
    companyName: pick(row, mapping.companyName),
    contactName: pick(row, mapping.contactName),
    phone: pick(row, mapping.phone),
    email: pick(row, mapping.email),
    location: pick(row, mapping.location),
    industry: pick(row, mapping.industry),
    source: pick(row, mapping.source) || 'CSV import',
    stage: pick(row, mapping.stage) || 'new',
    productInterest: pick(row, mapping.productInterest) || 'Handheld Inkjet Batch Printer',
    estimatedValueUgx: pick(row, mapping.estimatedValueUgx),
    nextFollowUpAt: pick(row, mapping.nextFollowUpAt),
    notes: pick(row, mapping.notes),
  }));
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = String(value ?? '');
  // Neutralize spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function downloadLeadsCsv(leads: Lead[]): void {
  const headers = [
    'Company',
    'Contact',
    'Phone',
    'Email',
    'Location',
    'Industry',
    'Source',
    'Stage',
    'Product Interest',
    'Estimated Value (UGX)',
    'Next Follow-Up',
    'Notes',
  ];
  const lines = [headers.join(',')];
  for (const l of leads) {
    lines.push(
      [
        l.companyName,
        l.contactName,
        l.phone,
        l.email,
        l.location,
        l.industry,
        l.source,
        l.stage,
        l.productInterest,
        l.estimatedValueUgx,
        l.nextFollowUpAt ? l.nextFollowUpAt.slice(0, 10) : '',
        l.notes,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gavalter-leads-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
