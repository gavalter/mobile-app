import crypto from 'crypto';
import type { Express, Response } from 'express';
import {
  appendActivity,
  appendAudit,
  loadStore,
  saveStore,
} from './store.ts';
import {
  isAdminRole,
  requireAdmin,
  requireAuth,
  toPublicUser,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  isSupabaseConfigured,
  sbAppendAudit,
  sbListLeads,
  sbListProducts,
  sbUpdateLead,
} from './supabase.ts';
import {
  orderTotalUgx,
  sbGetSettings,
  sbListApprovals,
  sbListAuditLog,
  sbListOrders,
} from './supabase-ext.ts';
import {
  sbAppendSheetSyncLog,
  sbCreateCustomer,
  sbCreateExpense,
  sbCreateSupplier,
  sbCreateSupplierQuote,
  sbCreateWarrantyClaim,
  sbDeleteCustomer,
  sbDeleteSupplier,
  sbGetSecurityPolicy,
  sbGetSheetSyncConfig,
  sbListCustomers,
  sbListExpenses,
  sbListSupplierQuotes,
  sbListSuppliers,
  sbListWarrantyClaims,
  sbSaveSecurityPolicy,
  sbSaveSheetSyncConfig,
  sbUpdateWarrantyClaim,
} from './supabase-os.ts';
import type {
  Customer,
  Expense,
  ExpenseCategory,
  FinancePnlSummary,
  GoogleSheetsTabName,
  Supplier,
  SupplierQuote,
  SupplierQuoteStatus,
  SupplierVerificationStatus,
  TraceabilityReport,
  WarrantyClaim,
  WarrantyStatus,
  WarrantyType,
} from '../src/types.ts';

function txt(v: unknown, max = 240): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function num(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
  if (typeof v === 'string') {
    const p = Number.parseFloat(v.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(p) && p >= 0) return Math.round(p);
  }
  return 0;
}

const VALID_VERIFICATION: SupplierVerificationStatus[] = ['unverified', 'pending', 'verified'];
const VALID_SQ_STATUS: SupplierQuoteStatus[] = ['requested', 'received', 'accepted', 'rejected', 'expired'];
const VALID_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'procurement',
  'shipping',
  'customs',
  'local_delivery',
  'marketing',
  'operations',
  'salaries',
  'warranty',
  'other',
];
const VALID_WARRANTY_STATUS: WarrantyStatus[] = ['open', 'inspecting', 'repairing', 'resolved', 'closed'];
const VALID_WARRANTY_TYPE: WarrantyType[] = ['warranty', 'complaint', 'maintenance', 'return'];

const SHEET_TABS: GoogleSheetsTabName[] = [
  'Leads',
  'Outreach',
  'Customers',
  'Products',
  'Suppliers',
  'Quotations',
  'Orders',
  'Payments',
  'Expenses',
  'Logistics',
  'Sales reports',
];

function extractGoogleToken(req: AuthenticatedRequest): string {
  const raw = req.headers['x-google-access-token'];
  return typeof raw === 'string' ? raw.trim() : '';
}

function isValidSpreadsheetId(id: string): boolean {
  return /^[a-zA-Z0-9-_]{20,120}$/.test(id);
}

async function googleSheetsFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {},
  attempts = 3
): Promise<globalThis.Response> {
  let lastError: Error | null = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...(init.headers as Record<string, string> | undefined),
        },
      });
      if ((res.status === 429 || res.status >= 500) && i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, i)));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Network error');
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, i)));
      }
    }
  }
  throw lastError ?? new Error('Google Sheets request failed.');
}

async function sheetTabData(): Promise<Record<GoogleSheetsTabName, string[][]>> {
  const useSb = isSupabaseConfigured();
  const s = useSb ? null : loadStore();
  const [leads, customers, products, suppliers, orders, expenses, warrantyClaims] = useSb
    ? await Promise.all([
        sbListLeads(),
        sbListCustomers(),
        sbListProducts(),
        sbListSuppliers(),
        sbListOrders(),
        sbListExpenses(),
        sbListWarrantyClaims(),
      ])
    : [
        s!.leads,
        s!.customers,
        s!.products,
        s!.suppliers,
        s!.orders,
        s!.expenses,
        s!.warrantyClaims,
      ];

  const outreachRows: string[][] = [
    ['Log ID', 'Lead ID', 'Company', 'Type', 'Summary', 'Due Date', 'Completed', 'Created By', 'Created At'],
  ];
  for (const lead of leads) {
    for (const log of lead.logs) {
      outreachRows.push([
        log.id,
        lead.id,
        lead.companyName,
        log.type,
        log.summary,
        log.dueDate || '',
        log.completed ? 'Yes' : 'No',
        log.createdBy,
        log.createdAt,
      ]);
    }
  }

  const confirmedOrders = orders.filter((o) =>
    o.status === 'paid' || o.status === 'dispatched' || o.status === 'delivered'
  );
  const confirmedRevenue = confirmedOrders.reduce((sum, o) => sum + orderTotalUgx(o), 0);
  const totalCollected = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + (o.amountPaidUgx || 0), 0);
  const totalExpenses = expenses.reduce((sum, e) => sum + e.amountUgx, 0);

  return {
    Leads: [
      ['ID', 'Company', 'Contact', 'Phone', 'Email', 'Location', 'Industry', 'Source', 'Stage', 'Product Interest', 'Est. Value (UGX)', 'Next Follow-Up', 'Updated At'],
      ...leads.map((l) => [
        l.id,
        l.companyName,
        l.contactName,
        l.phone,
        l.email,
        l.location,
        l.industry,
        l.source,
        l.stage,
        l.productInterest,
        String(l.estimatedValueUgx),
        l.nextFollowUpAt || '',
        l.updatedAt,
      ]),
    ],
    Outreach: outreachRows,
    Customers: [
      ['ID', 'Lead ID', 'Company', 'Contact', 'Phone', 'Email', 'Location', 'Industry', 'Tax ID', 'Created At'],
      ...customers.map((c) => [
        c.id,
        c.leadId || '',
        c.companyName,
        c.contactName,
        c.phone,
        c.email,
        c.location,
        c.industry,
        c.taxId,
        c.createdAt,
      ]),
    ],
    Products: [
      ['ID', 'SKU', 'Name', 'Category', 'Lead Product', 'Unit Price (UGX)', 'Supplier Cost (UGX)', 'Delivery Cost (UGX)', 'Landed Cost (UGX)', 'Supplier', 'Verification', 'Updated At'],
      ...products.map((p) => [
        p.id,
        p.sku,
        p.name,
        p.category,
        p.isLeadProduct ? 'Yes' : 'No',
        String(p.unitPriceUgx),
        String(p.supplierCostUgx),
        String(p.deliveryCostUgx),
        String(p.supplierCostUgx + p.deliveryCostUgx),
        p.supplierName,
        p.supplierVerification,
        p.updatedAt,
      ]),
    ],
    Suppliers: [
      ['ID', 'Name', 'Contact', 'Phone', 'Email', 'Country', 'City', 'Categories', 'Lead Time (Days)', 'Verification', 'Updated At'],
      ...suppliers.map((sup) => [
        sup.id,
        sup.name,
        sup.contactPerson,
        sup.phone,
        sup.email,
        sup.country,
        sup.city,
        sup.categories,
        String(sup.leadTimeDays),
        sup.verification,
        sup.updatedAt,
      ]),
    ],
    Quotations: [
      ['ID', 'Order Number', 'Lead ID', 'Customer', 'Product', 'Qty', 'Unit Price (UGX)', 'Delivery Fee (UGX)', 'Total (UGX)', 'Status', 'Created At'],
      ...orders
        .filter((o) => o.status === 'quote' || o.status === 'awaiting_payment')
        .map((o) => [
          o.id,
          o.orderNumber,
          o.leadId || '',
          o.customerName,
          o.productName,
          String(o.quantity),
          String(o.unitPriceUgx),
          String(o.deliveryFeeUgx),
          String(orderTotalUgx(o)),
          o.status,
          o.createdAt,
        ]),
    ],
    Orders: [
      ['ID', 'Order Number', 'Lead ID', 'Customer', 'Phone', 'Product', 'Qty', 'Total (UGX)', 'Paid (UGX)', 'Status', 'Delivery Status', 'Approved By', 'Updated At'],
      ...orders.map((o) => [
        o.id,
        o.orderNumber,
        o.leadId || '',
        o.customerName,
        o.customerPhone,
        o.productName,
        String(o.quantity),
        String(orderTotalUgx(o)),
        String(o.amountPaidUgx),
        o.status,
        o.deliveryStatus,
        o.approvedBy || '',
        o.updatedAt,
      ]),
    ],
    Payments: [
      ['Order ID', 'Order Number', 'Customer', 'Amount Paid (UGX)', 'Order Total (UGX)', 'Balance (UGX)', 'Method', 'Reference', 'Approved By', 'Approved At'],
      ...orders
        .filter((o) => o.amountPaidUgx > 0)
        .map((o) => {
          const total = orderTotalUgx(o);
          return [
            o.id,
            o.orderNumber,
            o.customerName,
            String(o.amountPaidUgx),
            String(total),
            String(Math.max(0, total - o.amountPaidUgx)),
            o.paymentMethod,
            o.paymentReference,
            o.approvedBy || '',
            o.approvedAt || '',
          ];
        }),
    ],
    Expenses: [
      ['ID', 'Title', 'Category', 'Amount (UGX)', 'Order ID', 'Supplier ID', 'Payment Method', 'Reference', 'Date', 'Approved By'],
      ...expenses.map((e) => [
        e.id,
        e.title,
        e.category,
        String(e.amountUgx),
        e.orderId || '',
        e.supplierId || '',
        e.paymentMethod,
        e.reference,
        e.incurredDate,
        e.approvedBy || '',
      ]),
    ],
    Logistics: [
      ['Order ID', 'Order Number', 'Customer', 'Phone', 'Delivery Address', 'Delivery Status', 'Order Status', 'Updated At'],
      ...orders.map((o) => [
        o.id,
        o.orderNumber,
        o.customerName,
        o.customerPhone,
        o.deliveryAddress,
        o.deliveryStatus,
        o.status,
        o.updatedAt,
      ]),
    ],
    'Sales reports': [
      ['Metric', 'Value', 'Generated At'],
      ['Total Leads', String(leads.length), new Date().toISOString()],
      ['Customers', String(customers.length), new Date().toISOString()],
      ['Confirmed Orders', String(confirmedOrders.length), new Date().toISOString()],
      ['Confirmed Revenue (UGX)', String(confirmedRevenue), new Date().toISOString()],
      ['Total Collected (UGX)', String(totalCollected), new Date().toISOString()],
      ['Total Expenses (UGX)', String(totalExpenses), new Date().toISOString()],
      ['Open Warranty Tickets', String(warrantyClaims.filter((w) => w.status !== 'resolved' && w.status !== 'closed').length), new Date().toISOString()],
    ],
  };
}

export interface SheetSyncConflict {
  tab: string;
  id: string;
  sheetUpdatedAt: string;
  dbUpdatedAt: string;
}

function sanitizeSheetCell(raw: string): string {
  const s = String(raw ?? '');
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) {
    return `'${s}`;
  }
  return s;
}

/**
 * Syncs rows into a single tab preserving any unrelated existing rows outside our stable record IDs.
 * Uses column A as the stable unique record ID for upsert-based duplicate prevention,
 * RAW input mode + formula-injection sanitization, and non-destructive timestamp conflict detection.
 * Supabase remains the primary source of truth.
 */
async function syncTabUpsert(
  spreadsheetId: string,
  tabName: string,
  rows: string[][],
  accessToken: string
): Promise<{ count: number; conflicts: SheetSyncConflict[] }> {
  const encodedRange = encodeURIComponent(`'${tabName}'!A1:Z5000`);
  const existingRes = await googleSheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodedRange}`,
    accessToken
  );
  let existingRows: string[][] = [];
  if (existingRes.ok) {
    const json = (await existingRes.json()) as { values?: string[][] };
    existingRows = Array.isArray(json.values) ? json.values : [];
  }

  const header = rows[0]!;
  const updatedIdx = header.findIndex((h) => h === 'Updated At');
  const incomingData = rows.slice(1).map((r) => r.map(sanitizeSheetCell));
  const incomingById = new Map<string, string[]>();
  for (const r of incomingData) {
    if (r[0]) incomingById.set(r[0], r);
  }

  // Merge: keep unrelated rows intact, update matching IDs in place, detect newer Sheet timestamps
  const merged: string[][] = [header];
  const seenIds = new Set<string>();
  const conflicts: SheetSyncConflict[] = [];
  for (let i = 1; i < existingRows.length; i++) {
    const oldRow = existingRows[i]!;
    const oldId = oldRow[0] || '';
    if (oldId && incomingById.has(oldId)) {
      const nextRow = incomingById.get(oldId)!;
      if (updatedIdx >= 0) {
        const sheetTsRaw = String(oldRow[updatedIdx] || '').trim();
        const dbTsRaw = String(nextRow[updatedIdx] || '').trim();
        const sheetTs = sheetTsRaw ? Date.parse(sheetTsRaw) : NaN;
        const dbTs = dbTsRaw ? Date.parse(dbTsRaw) : NaN;
        if (Number.isFinite(sheetTs) && Number.isFinite(dbTs) && sheetTs > dbTs) {
          conflicts.push({ tab: tabName, id: oldId, sheetUpdatedAt: sheetTsRaw, dbUpdatedAt: dbTsRaw });
        }
      }
      merged.push(nextRow);
      seenIds.add(oldId);
    } else if (oldRow.some((cell) => cell !== '')) {
      merged.push(oldRow);
    }
  }
  for (const [id, r] of incomingById.entries()) {
    if (!seenIds.has(id)) {
      merged.push(r);
    }
  }

  const writeRange = encodeURIComponent(`'${tabName}'!A1`);
  const putRes = await googleSheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${writeRange}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values: merged }),
    }
  );
  if (!putRes.ok) {
    const body = await putRes.text();
    throw new Error(`Failed writing tab "${tabName}" (${putRes.status}): ${body.slice(0, 180)}`);
  }
  return { count: incomingData.length, conflicts };
}

export function registerOsRoutes(app: Express): void {
  // --- CUSTOMERS ---
  app.get('/api/customers', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        res.json({ customers: await sbListCustomers() });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    res.json({ customers: loadStore().customers });
  });

  app.post('/api/customers', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const companyName = txt(req.body?.companyName, 140);
    if (!companyName) {
      res.status(400).json({ error: 'Company name is required.' });
      return;
    }
    const payload = {
      leadId: txt(req.body?.leadId, 80) || null,
      companyName,
      contactName: txt(req.body?.contactName, 100),
      phone: txt(req.body?.phone, 40),
      email: txt(req.body?.email, 120),
      location: txt(req.body?.location, 120),
      industry: txt(req.body?.industry, 80),
      taxId: txt(req.body?.taxId, 60),
      notes: txt(req.body?.notes, 1000),
    };
    if (isSupabaseConfigured() && req.user) {
      try {
        const customer = await sbCreateCustomer(payload, req.user);
        res.status(201).json({ customer });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const state = loadStore();
    const now = new Date().toISOString();
    const customer: Customer = {
      id: `cus-${crypto.randomUUID()}`,
      ...payload,
      createdBy: req.user?.name || 'User',
      createdAt: now,
      updatedAt: now,
    };
    state.customers.unshift(customer);
    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: 'added customer',
      target: customer.companyName,
      category: 'system',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'customer_created',
      entityType: 'customer',
      entityId: customer.id,
      details: `Created customer ${customer.companyName}`,
    });
    saveStore(state);
    res.status(201).json({ customer });
  });

  app.post('/api/customers/from-lead/:leadId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const leadId = txt(req.params.leadId, 80);
    if (isSupabaseConfigured() && req.user) {
      try {
        const [leads, customers] = await Promise.all([sbListLeads(), sbListCustomers()]);
        const lead = leads.find((l) => l.id === leadId);
        if (!lead) {
          res.status(404).json({ error: 'Lead not found.' });
          return;
        }
        const existing = customers.find((c) => c.leadId === lead.id);
        if (existing) {
          res.json({ customer: existing, alreadyConverted: true });
          return;
        }
        const customer = await sbCreateCustomer(
          {
            leadId: lead.id,
            companyName: lead.companyName,
            contactName: lead.contactName,
            phone: lead.phone,
            email: lead.email,
            location: lead.location,
            industry: lead.industry,
            taxId: '',
            notes: lead.notes,
          },
          req.user
        );
        await sbUpdateLead(lead.id, { stage: 'won' }, req.user);
        await sbAppendAudit({
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'lead_converted_to_customer',
          entityType: 'customer',
          entityId: customer.id,
          details: `Converted lead ${lead.companyName} (${lead.id}) to customer`,
        });
        res.status(201).json({ customer });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const state = loadStore();
    const lead = state.leads.find((l) => l.id === leadId);
    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const existing = state.customers.find((c) => c.leadId === lead.id);
    if (existing) {
      res.json({ customer: existing, alreadyConverted: true });
      return;
    }
    const now = new Date().toISOString();
    const customer: Customer = {
      id: `cus-${crypto.randomUUID()}`,
      leadId: lead.id,
      companyName: lead.companyName,
      contactName: lead.contactName,
      phone: lead.phone,
      email: lead.email,
      location: lead.location,
      industry: lead.industry,
      taxId: '',
      notes: lead.notes,
      createdBy: req.user?.name || 'User',
      createdAt: now,
      updatedAt: now,
    };
    lead.stage = 'won';
    lead.updatedAt = now;
    state.customers.unshift(customer);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'lead_converted_to_customer',
      entityType: 'customer',
      entityId: customer.id,
      details: `Converted lead ${lead.companyName} (${lead.id}) to customer`,
    });
    saveStore(state);
    res.status(201).json({ customer });
  });

  app.delete('/api/customers/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.id, 80);
    if (isSupabaseConfigured() && req.user) {
      try {
        const removed = await sbDeleteCustomer(id, req.user);
        if (!removed) {
          res.status(404).json({ error: 'Customer not found.' });
          return;
        }
        res.json({ ok: true });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const state = loadStore();
    const idx = state.customers.findIndex((c) => c.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const [removed] = state.customers.splice(idx, 1);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'customer_deleted',
      entityType: 'customer',
      entityId: id,
      details: `Deleted customer ${removed!.companyName}`,
    });
    saveStore(state);
    res.json({ ok: true });
  });

  // --- SUPPLIERS ---
  app.get('/api/suppliers', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        res.json({ suppliers: await sbListSuppliers() });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    res.json({ suppliers: loadStore().suppliers });
  });

  app.post('/api/suppliers', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const name = txt(req.body?.name, 140);
    if (!name) {
      res.status(400).json({ error: 'Supplier name is required.' });
      return;
    }
    const rawVer = txt(req.body?.verification, 32).toLowerCase();
    const verification: SupplierVerificationStatus = (VALID_VERIFICATION as string[]).includes(rawVer)
      ? (rawVer as SupplierVerificationStatus)
      : 'unverified';
    const payload = {
      name,
      contactPerson: txt(req.body?.contactPerson, 100),
      phone: txt(req.body?.phone, 40),
      email: txt(req.body?.email, 120),
      country: txt(req.body?.country, 80),
      city: txt(req.body?.city, 80),
      categories: txt(req.body?.categories, 160),
      leadTimeDays: num(req.body?.leadTimeDays),
      verification,
      notes: txt(req.body?.notes, 1000),
    };
    if (isSupabaseConfigured() && req.user) {
      try {
        const supplier = await sbCreateSupplier(payload, req.user);
        res.status(201).json({ supplier });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const now = new Date().toISOString();
    const supplier: Supplier = {
      id: `sup-${crypto.randomUUID()}`,
      ...payload,
      createdAt: now,
      updatedAt: now,
    };
    const state = loadStore();
    state.suppliers.unshift(supplier);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'supplier_created',
      entityType: 'supplier',
      entityId: supplier.id,
      details: `Added supplier ${supplier.name} (${supplier.verification})`,
    });
    saveStore(state);
    res.status(201).json({ supplier });
  });

  app.delete('/api/suppliers/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.id, 80);
    if (isSupabaseConfigured() && req.user) {
      try {
        const removed = await sbDeleteSupplier(id, req.user);
        if (!removed) {
          res.status(404).json({ error: 'Supplier not found.' });
          return;
        }
        res.json({ ok: true });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const state = loadStore();
    const idx = state.suppliers.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Supplier not found.' });
      return;
    }
    const [removed] = state.suppliers.splice(idx, 1);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'supplier_deleted',
      entityType: 'supplier',
      entityId: id,
      details: `Deleted supplier ${removed!.name}`,
    });
    saveStore(state);
    res.json({ ok: true });
  });

  // --- SUPPLIER QUOTES & PROCUREMENT ---
  app.get('/api/supplier-quotes', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        res.json({ quotes: await sbListSupplierQuotes() });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    res.json({ quotes: loadStore().supplierQuotes });
  });

  app.post('/api/supplier-quotes', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const supplierName = txt(req.body?.supplierName, 140);
    const productName = txt(req.body?.productName, 140);
    if (!supplierName || !productName) {
      res.status(400).json({ error: 'Supplier and product name are required.' });
      return;
    }
    const unitCostUgx = num(req.body?.unitCostUgx);
    const freightCostUgx = num(req.body?.freightCostUgx);
    const customsTaxUgx = num(req.body?.customsTaxUgx);
    const localDeliveryUgx = num(req.body?.localDeliveryUgx);
    const landedUnitCostUgx = unitCostUgx + freightCostUgx + customsTaxUgx + localDeliveryUgx;
    const rawStatus = txt(req.body?.status, 32).toLowerCase();
    const status: SupplierQuoteStatus = (VALID_SQ_STATUS as string[]).includes(rawStatus)
      ? (rawStatus as SupplierQuoteStatus)
      : 'received';

    if (isSupabaseConfigured() && req.user) {
      try {
        const existing = await sbListSupplierQuotes();
        const quote = await sbCreateSupplierQuote(
          {
            referenceNumber: `RFQ-${new Date().getFullYear()}-${String(existing.length + 1).padStart(4, '0')}`,
            supplierId: txt(req.body?.supplierId, 80) || null,
            supplierName,
            productId: txt(req.body?.productId, 80) || null,
            productName,
            moq: Math.max(1, num(req.body?.moq) || 1),
            unitCostUgx,
            freightCostUgx,
            customsTaxUgx,
            localDeliveryUgx,
            landedUnitCostUgx,
            leadTimeDays: num(req.body?.leadTimeDays),
            validUntil: txt(req.body?.validUntil, 40) || null,
            status,
            notes: txt(req.body?.notes, 1000),
          },
          req.user
        );
        res.status(201).json({ quote });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }

    const state = loadStore();
    const now = new Date().toISOString();
    const quote: SupplierQuote = {
      id: `sq-${crypto.randomUUID()}`,
      referenceNumber: `RFQ-${new Date().getFullYear()}-${String(state.supplierQuotes.length + 1).padStart(4, '0')}`,
      supplierId: txt(req.body?.supplierId, 80) || null,
      supplierName,
      productId: txt(req.body?.productId, 80) || null,
      productName,
      moq: Math.max(1, num(req.body?.moq) || 1),
      unitCostUgx,
      freightCostUgx,
      customsTaxUgx,
      localDeliveryUgx,
      landedUnitCostUgx,
      leadTimeDays: num(req.body?.leadTimeDays),
      validUntil: txt(req.body?.validUntil, 40) || null,
      status,
      notes: txt(req.body?.notes, 1000),
      createdBy: req.user?.name || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    state.supplierQuotes.unshift(quote);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'supplier_quote_created',
      entityType: 'supplier_quote',
      entityId: quote.id,
      details: `${quote.referenceNumber} from ${supplierName} — landed UGX ${landedUnitCostUgx.toLocaleString()}`,
    });
    saveStore(state);
    res.status(201).json({ quote });
  });

  // --- EXPENSES & P&L ---
  app.get('/api/expenses', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        res.json({ expenses: await sbListExpenses() });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    res.json({ expenses: loadStore().expenses });
  });

  app.post('/api/expenses', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const title = txt(req.body?.title, 160);
    const amountUgx = num(req.body?.amountUgx);
    if (!title || amountUgx <= 0) {
      res.status(400).json({ error: 'Expense title and positive UGX amount are required.' });
      return;
    }
    const rawCat = txt(req.body?.category, 32).toLowerCase();
    const category: ExpenseCategory = (VALID_EXPENSE_CATEGORIES as string[]).includes(rawCat)
      ? (rawCat as ExpenseCategory)
      : 'operations';
    const now = new Date().toISOString();
    const payload = {
      title,
      category,
      amountUgx,
      orderId: txt(req.body?.orderId, 80) || null,
      supplierId: txt(req.body?.supplierId, 80) || null,
      paymentMethod: txt(req.body?.paymentMethod, 60),
      reference: txt(req.body?.reference, 100),
      incurredDate: txt(req.body?.incurredDate, 40) || now,
      notes: txt(req.body?.notes, 1000),
    };
    if (isSupabaseConfigured() && req.user) {
      try {
        const expense = await sbCreateExpense(payload, req.user);
        res.status(201).json({ expense });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const expense: Expense = {
      id: `exp-${crypto.randomUUID()}`,
      ...payload,
      approvedBy: req.user?.name || 'Admin',
      createdBy: req.user?.name || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    const state = loadStore();
    state.expenses.unshift(expense);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'expense_recorded',
      entityType: 'expense',
      entityId: expense.id,
      details: `${title} (${category}) — UGX ${amountUgx.toLocaleString()}`,
    });
    saveStore(state);
    res.status(201).json({ expense });
  });

  app.get('/api/finance/pnl', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const useSb = isSupabaseConfigured();
      const s = useSb ? null : loadStore();
      const [orders, products, expenses, warrantyClaims] = useSb
        ? await Promise.all([
            sbListOrders(),
            sbListProducts(),
            sbListExpenses(),
            sbListWarrantyClaims(),
          ])
        : [s!.orders, s!.products, s!.expenses, s!.warrantyClaims];

      const confirmedOrders = orders.filter(
        (o) => o.status === 'paid' || o.status === 'dispatched' || o.status === 'delivered'
      );
      const confirmedRevenueUgx = confirmedOrders.reduce((sum, o) => sum + orderTotalUgx(o), 0);
      const collectedPaymentsUgx = orders
        .filter((o) => o.status !== 'cancelled')
        .reduce((sum, o) => sum + (o.amountPaidUgx || 0), 0);
      const activeOrdersTotal = orders
        .filter((o) => o.status !== 'cancelled' && o.status !== 'quote')
        .reduce((sum, o) => sum + orderTotalUgx(o), 0);

      const productById = new Map(products.map((p) => [p.id, p]));
      const estimatedCogsUgx = confirmedOrders.reduce((sum, o) => {
        const prod = o.productId ? productById.get(o.productId) : undefined;
        if (!prod) return sum;
        return sum + o.quantity * (prod.supplierCostUgx + prod.deliveryCostUgx);
      }, 0);

      const totalExpensesUgx = expenses.reduce((sum, e) => sum + e.amountUgx, 0);
      const grossProfitUgx = confirmedRevenueUgx - estimatedCogsUgx;
      const grossMarginPct =
        confirmedRevenueUgx > 0 ? Math.round((grossProfitUgx / confirmedRevenueUgx) * 1000) / 10 : 0;

      const byCat = new Map<ExpenseCategory, number>();
      for (const e of expenses) {
        byCat.set(e.category, (byCat.get(e.category) || 0) + e.amountUgx);
      }

      const summary: FinancePnlSummary = {
        confirmedRevenueUgx,
        collectedPaymentsUgx,
        outstandingReceivablesUgx: Math.max(0, activeOrdersTotal - collectedPaymentsUgx),
        estimatedCogsUgx,
        totalExpensesUgx,
        grossProfitUgx,
        grossMarginPct,
        netOperatingProfitUgx: grossProfitUgx - totalExpensesUgx,
        expensesByCategory: Array.from(byCat.entries()).map(([category, amountUgx]) => ({
          category,
          amountUgx,
        })),
        openWarrantyCount: warrantyClaims.filter(
          (w) => w.status !== 'resolved' && w.status !== 'closed'
        ).length,
      };
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
    }
  });

  // --- WARRANTY, COMPLAINTS & AFTER-SALES ---
  app.get('/api/warranty-claims', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        res.json({ claims: await sbListWarrantyClaims() });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    res.json({ claims: loadStore().warrantyClaims });
  });

  app.post('/api/warranty-claims', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const issueSummary = txt(req.body?.issueSummary, 1000);
    const customerName = txt(req.body?.customerName, 140);
    if (!issueSummary || !customerName) {
      res.status(400).json({ error: 'Customer name and issue summary are required.' });
      return;
    }
    const rawType = txt(req.body?.type, 24).toLowerCase();
    const type: WarrantyType = (VALID_WARRANTY_TYPE as string[]).includes(rawType)
      ? (rawType as WarrantyType)
      : 'warranty';
    const now = new Date().toISOString();
    if (isSupabaseConfigured() && req.user) {
      try {
        const existing = await sbListWarrantyClaims();
        const claim = await sbCreateWarrantyClaim(
          {
            ticketNumber: `SR-${new Date().getFullYear()}-${String(existing.length + 1).padStart(4, '0')}`,
            type,
            status: 'open',
            orderId: txt(req.body?.orderId, 80) || null,
            customerId: txt(req.body?.customerId, 80) || null,
            customerName,
            productId: txt(req.body?.productId, 80) || null,
            productName: txt(req.body?.productName, 140),
            serialNumber: txt(req.body?.serialNumber, 100),
            issueSummary,
            resolutionNotes: txt(req.body?.resolutionNotes, 1000),
            reportedAt: now,
            resolvedAt: null,
          },
          req.user
        );
        res.status(201).json({ claim });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const state = loadStore();
    const claim: WarrantyClaim = {
      id: `war-${crypto.randomUUID()}`,
      ticketNumber: `SR-${new Date().getFullYear()}-${String(state.warrantyClaims.length + 1).padStart(4, '0')}`,
      type,
      status: 'open',
      orderId: txt(req.body?.orderId, 80) || null,
      customerId: txt(req.body?.customerId, 80) || null,
      customerName,
      productId: txt(req.body?.productId, 80) || null,
      productName: txt(req.body?.productName, 140),
      serialNumber: txt(req.body?.serialNumber, 100),
      issueSummary,
      resolutionNotes: txt(req.body?.resolutionNotes, 1000),
      reportedAt: now,
      resolvedAt: null,
      createdBy: req.user?.name || 'User',
      updatedAt: now,
    };
    state.warrantyClaims.unshift(claim);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'warranty_claim_created',
      entityType: 'warranty_claim',
      entityId: claim.id,
      details: `Opened ${claim.ticketNumber} (${type}) for ${customerName}`,
    });
    saveStore(state);
    res.status(201).json({ claim });
  });

  app.patch('/api/warranty-claims/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.id, 80);
    const patch: Partial<{ status: WarrantyStatus; resolutionNotes: string }> = {};
    if (req.body?.status !== undefined) {
      const s = txt(req.body.status, 24).toLowerCase();
      if ((VALID_WARRANTY_STATUS as string[]).includes(s)) {
        patch.status = s as WarrantyStatus;
      }
    }
    if (req.body?.resolutionNotes !== undefined) {
      patch.resolutionNotes = txt(req.body.resolutionNotes, 1000);
    }
    if (isSupabaseConfigured() && req.user) {
      try {
        const claim = await sbUpdateWarrantyClaim(id, patch, req.user);
        if (!claim) {
          res.status(404).json({ error: 'Warranty ticket not found.' });
          return;
        }
        res.json({ claim });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const state = loadStore();
    const claim = state.warrantyClaims.find((w) => w.id === id);
    if (!claim) {
      res.status(404).json({ error: 'Warranty ticket not found.' });
      return;
    }
    if (patch.status !== undefined) {
      claim.status = patch.status;
      if (patch.status === 'resolved' || patch.status === 'closed') claim.resolvedAt = new Date().toISOString();
    }
    if (patch.resolutionNotes !== undefined) {
      claim.resolutionNotes = patch.resolutionNotes;
    }
    claim.updatedAt = new Date().toISOString();
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'warranty_claim_updated',
      entityType: 'warranty_claim',
      entityId: id,
      details: `Updated ${claim.ticketNumber} to ${claim.status}`,
    });
    saveStore(state);
    res.json({ claim });
  });

  // --- END-TO-END TRACEABILITY ---
  app.get('/api/trace/:entityId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.entityId, 80);
    try {
      const useSb = isSupabaseConfigured();
      const s = useSb ? null : loadStore();
      const [leads, customers, allOrders, allExpenses, allWarranty] = useSb
        ? await Promise.all([
            sbListLeads(),
            sbListCustomers(),
            sbListOrders(),
            sbListExpenses(),
            sbListWarrantyClaims(),
          ])
        : [s!.leads, s!.customers, s!.orders, s!.expenses, s!.warrantyClaims];

      const lead = leads.find((l) => l.id === id) || null;
      const customer =
        customers.find((c) => c.id === id || (lead && c.leadId === lead.id)) || null;
      const resolvedLead =
        lead || (customer?.leadId ? leads.find((l) => l.id === customer.leadId) || null : null);
      const orders = allOrders.filter(
        (o) =>
          o.id === id ||
          (resolvedLead && o.leadId === resolvedLead.id) ||
          (customer && o.customerName.toLowerCase() === customer.companyName.toLowerCase())
      );
      const orderIds = new Set(orders.map((o) => o.id));
      const expenses = allExpenses.filter((e) => e.orderId && orderIds.has(e.orderId));
      const warrantyClaims = allWarranty.filter(
        (w) =>
          (w.orderId && orderIds.has(w.orderId)) ||
          (customer && w.customerId === customer.id)
      );
      const report: TraceabilityReport = {
        lead: resolvedLead,
        customer,
        orders,
        expenses,
        warrantyClaims,
      };
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
    }
  });

  // --- SECURITY POLICY ---
  app.get('/api/security/policy', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        res.json({ policy: await sbGetSecurityPolicy() });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    res.json({ policy: loadStore().securityPolicy });
  });

  app.patch('/api/security/policy', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const patch: Partial<{ sessionTimeoutMinutes: number }> = {};
    if (req.body?.sessionTimeoutMinutes !== undefined) {
      patch.sessionTimeoutMinutes = Math.max(15, Math.min(60 * 24 * 30, num(req.body.sessionTimeoutMinutes) || 60 * 24 * 7));
    }
    if (isSupabaseConfigured()) {
      try {
        const policy = await sbSaveSecurityPolicy(patch);
        res.json({ policy });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    const state = loadStore();
    if (patch.sessionTimeoutMinutes !== undefined) {
      state.securityPolicy.sessionTimeoutMinutes = patch.sessionTimeoutMinutes;
    }
    state.securityPolicy.updatedAt = new Date().toISOString();
    appendAudit(state, {
      actorId: req.user!.id,
      actorName: req.user!.name,
      actorRole: req.user!.role,
      action: 'security_policy_updated',
      entityType: 'security',
      entityId: 'policy',
      details: `Updated session timeout policy (${state.securityPolicy.sessionTimeoutMinutes} minutes)`,
    });
    saveStore(state);
    res.json({ policy: state.securityPolicy });
  });

  // --- ADMIN BACKUP EXPORT (Sanitized: zero password hashes or secrets) ---
  app.get('/api/backup/export', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (isSupabaseConfigured()) {
        const [
          leads,
          customers,
          suppliers,
          supplierQuotes,
          products,
          orders,
          expenses,
          warrantyClaims,
          approvals,
          settings,
          securityPolicy,
          sheetSync,
          auditLog,
        ] = await Promise.all([
          sbListLeads(),
          sbListCustomers(),
          sbListSuppliers(),
          sbListSupplierQuotes(),
          sbListProducts(),
          sbListOrders(),
          sbListExpenses(),
          sbListWarrantyClaims(),
          sbListApprovals(),
          sbGetSettings(),
          sbGetSecurityPolicy(),
          sbGetSheetSyncConfig(),
          sbListAuditLog(200),
        ]);
        res.setHeader('Content-Disposition', `attachment; filename="gavalter-os-backup-${new Date().toISOString().slice(0, 10)}.json"`);
        res.json({
          exportedAt: new Date().toISOString(),
          exportedBy: req.user?.email,
          storage: 'supabase',
          leads,
          customers,
          suppliers,
          supplierQuotes,
          products,
          orders,
          expenses,
          warrantyClaims,
          approvals,
          settings,
          securityPolicy,
          sheetSync,
          auditLog,
        });
        return;
      }
      const s = loadStore();
      res.setHeader('Content-Disposition', `attachment; filename="gavalter-os-backup-${new Date().toISOString().slice(0, 10)}.json"`);
      res.json({
        exportedAt: new Date().toISOString(),
        exportedBy: req.user?.email,
        storage: 'local',
        users: s.users.map(toPublicUser),
        leads: s.leads,
        customers: s.customers,
        suppliers: s.suppliers,
        supplierQuotes: s.supplierQuotes,
        products: s.products,
        orders: s.orders,
        expenses: s.expenses,
        warrantyClaims: s.warrantyClaims,
        approvals: s.approvals,
        settings: s.settings,
        securityPolicy: s.securityPolicy,
        sheetSync: s.sheetSync,
        auditLog: s.auditLog,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Backup export failed.' });
    }
  });

  // --- GOOGLE SHEETS API v4 SYNC (Client-Side OAuth Token via Header Only) ---
  app.get('/api/integrations/sheets/status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!isAdminRole(req.user?.role)) {
      res.status(403).json({ error: 'Admin permission is required to view integration settings.' });
      return;
    }
    if (isSupabaseConfigured()) {
      try {
        res.json({ config: await sbGetSheetSyncConfig(), tabs: SHEET_TABS });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Database error' });
        return;
      }
    }
    res.json({ config: loadStore().sheetSync, tabs: SHEET_TABS });
  });

  app.patch('/api/integrations/sheets/config', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const useSb = isSupabaseConfigured();
    const state = useSb ? null : loadStore();
    const cfg = useSb ? await sbGetSheetSyncConfig() : state!.sheetSync;
    if (req.body?.spreadsheetId !== undefined) {
      const id = txt(req.body.spreadsheetId, 120);
      if (id && !isValidSpreadsheetId(id)) {
        res.status(400).json({ error: 'Invalid Google Spreadsheet ID format.' });
        return;
      }
      cfg.spreadsheetId = id;
      cfg.spreadsheetUrl = id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '';
      cfg.lastTestOk = false;
    }
    if (req.body?.spreadsheetTitle !== undefined) {
      cfg.spreadsheetTitle = txt(req.body.spreadsheetTitle, 120) || 'GAVALTER AI Master Sync';
    }
    if (req.body?.autoSyncEnabled !== undefined) {
      cfg.autoSyncEnabled = Boolean(req.body.autoSyncEnabled);
    }
    if (useSb) {
      await sbSaveSheetSyncConfig(cfg);
      await sbAppendAudit({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'sheets_config_updated',
        entityType: 'integration',
        entityId: 'google_sheets',
        details: `Updated Google Sheets config (autoSync=${cfg.autoSyncEnabled})`,
      }).catch(() => undefined);
    } else {
      appendAudit(state!, {
        actorId: req.user!.id,
        actorName: req.user!.name,
        actorRole: req.user!.role,
        action: 'sheets_config_updated',
        entityType: 'integration',
        entityId: 'google_sheets',
        details: `Updated Google Sheets config (autoSync=${cfg.autoSyncEnabled})`,
      });
      saveStore(state!);
    }
    res.json({ config: cfg });
  });

  app.post('/api/integrations/sheets/create', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const googleToken = extractGoogleToken(req);
    if (!googleToken) {
      res.status(401).json({ error: 'Sign in with Google first to create a spreadsheet.' });
      return;
    }
    const title = txt(req.body?.title, 120) || 'GAVALTER AI Master Sync';
    try {
      const createRes = await googleSheetsFetch(
        'https://sheets.googleapis.com/v4/spreadsheets',
        googleToken,
        {
          method: 'POST',
          body: JSON.stringify({
            properties: { title },
            sheets: SHEET_TABS.map((t, index) => ({
              properties: { title: t, index },
            })),
          }),
        }
      );
      if (!createRes.ok) {
        const detail = await createRes.text();
        res.status(createRes.status === 401 ? 401 : 502).json({
          error: `Google Sheets API error (${createRes.status}): ${detail.slice(0, 200)}`,
        });
        return;
      }
      const created = (await createRes.json()) as { spreadsheetId: string; spreadsheetUrl: string };
      const useSb = isSupabaseConfigured();
      const state = useSb ? null : loadStore();
      const cfg = useSb ? await sbGetSheetSyncConfig() : state!.sheetSync;
      cfg.spreadsheetId = created.spreadsheetId;
      cfg.spreadsheetTitle = title;
      cfg.spreadsheetUrl =
        created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`;
      cfg.lastTestOk = false;
      if (useSb) {
        await sbSaveSheetSyncConfig(cfg);
        await sbAppendAudit({
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'sheets_spreadsheet_created',
          entityType: 'integration',
          entityId: created.spreadsheetId,
          details: `Created Google Sheet "${title}" with ${SHEET_TABS.length} tabs`,
        }).catch(() => undefined);
      } else {
        appendAudit(state!, {
          actorId: req.user!.id,
          actorName: req.user!.name,
          actorRole: req.user!.role,
          action: 'sheets_spreadsheet_created',
          entityType: 'integration',
          entityId: created.spreadsheetId,
          details: `Created Google Sheet "${title}" with ${SHEET_TABS.length} tabs`,
        });
        saveStore(state!);
      }
      res.status(201).json({ config: cfg });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to create spreadsheet.' });
    }
  });

  app.post('/api/integrations/sheets/test', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const googleToken = extractGoogleToken(req);
    if (!googleToken) {
      res.status(401).json({ error: 'Sign in with Google first to test Google Sheets access.' });
      return;
    }
    const useSb = isSupabaseConfigured();
    const state = useSb ? null : loadStore();
    const cfg = useSb ? await sbGetSheetSyncConfig() : state!.sheetSync;
    const spreadsheetId = txt(req.body?.spreadsheetId, 120) || cfg.spreadsheetId;
    if (!isValidSpreadsheetId(spreadsheetId)) {
      res.status(400).json({ error: 'Create or enter a valid Google Spreadsheet ID first.' });
      return;
    }
    const started = Date.now();
    try {
      // 1. Read spreadsheet metadata
      const metaRes = await googleSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`,
        googleToken
      );
      if (!metaRes.ok) {
        const errText = await metaRes.text();
        throw new Error(`Read failed (${metaRes.status}): ${errText.slice(0, 180)}`);
      }
      const meta = (await metaRes.json()) as {
        properties?: { title?: string };
        sheets?: Array<{ properties?: { title?: string } }>;
      };
      const existingTabs = (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean);

      // 2. Non-destructive read test on Sales reports tab cell A1
      const firstTab = existingTabs.includes('Sales reports') ? 'Sales reports' : existingTabs[0];
      if (!firstTab) throw new Error('Spreadsheet contains no visible sheets.');
      const testRange = encodeURIComponent(`'${firstTab}'!A1`);
      const readBackRes = await googleSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${testRange}`,
        googleToken
      );
      if (!readBackRes.ok) {
        throw new Error(`Cell read failed (${readBackRes.status}).`);
      }

      const durationMs = Date.now() - started;
      cfg.lastTestAt = new Date().toISOString();
      cfg.lastTestOk = true;
      cfg.lastError = '';
      if (meta.properties?.title) cfg.spreadsheetTitle = meta.properties.title;
      cfg.history.unshift({
        id: crypto.randomUUID(),
        spreadsheetId,
        status: 'test_ok',
        syncedBy: req.user!.name,
        tabCounts: { tabsFound: existingTabs.length },
        errorMessage: '',
        durationMs,
        createdAt: new Date().toISOString(),
      });
      cfg.history = cfg.history.slice(0, 50);
      if (useSb) {
        await sbSaveSheetSyncConfig(cfg);
        await sbAppendSheetSyncLog({
          spreadsheetId,
          status: 'test_ok',
          syncedBy: req.user!.name,
          tabCounts: { tabsFound: existingTabs.length },
          errorMessage: '',
          durationMs,
        }).catch(() => undefined);
      } else {
        saveStore(state!);
      }
      res.json({
        ok: true,
        title: meta.properties?.title || spreadsheetId,
        tabsFound: existingTabs,
        latencyMs: durationMs,
        config: cfg,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sheets test failed.';
      const durationMs = Date.now() - started;
      cfg.lastTestAt = new Date().toISOString();
      cfg.lastTestOk = false;
      cfg.lastError = msg;
      cfg.history.unshift({
        id: crypto.randomUUID(),
        spreadsheetId,
        status: 'error',
        syncedBy: req.user!.name,
        tabCounts: {},
        errorMessage: msg,
        durationMs,
        createdAt: new Date().toISOString(),
      });
      cfg.history = cfg.history.slice(0, 50);
      if (useSb) {
        await sbSaveSheetSyncConfig(cfg).catch(() => undefined);
        await sbAppendSheetSyncLog({
          spreadsheetId,
          status: 'error',
          syncedBy: req.user!.name,
          tabCounts: {},
          errorMessage: msg,
          durationMs,
        }).catch(() => undefined);
      } else {
        saveStore(state!);
      }
      res.status(502).json({ ok: false, error: msg, config: cfg });
    }
  });

  app.post('/api/integrations/sheets/sync', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const googleToken = extractGoogleToken(req);
    if (!googleToken) {
      res.status(401).json({ error: 'Sign in with Google first to sync to Google Sheets.' });
      return;
    }
    const useSb = isSupabaseConfigured();
    const state = useSb ? null : loadStore();
    const cfg = useSb ? await sbGetSheetSyncConfig() : state!.sheetSync;
    const spreadsheetId = txt(req.body?.spreadsheetId, 120) || cfg.spreadsheetId;
    if (!isValidSpreadsheetId(spreadsheetId)) {
      res.status(400).json({ error: 'Create or configure a valid Google Spreadsheet ID first.' });
      return;
    }

    const started = Date.now();
    try {
      // Ensure our 11 tabs exist without touching unrelated tabs
      const metaRes = await googleSheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
        googleToken
      );
      if (!metaRes.ok) {
        const text = await metaRes.text();
        throw new Error(`Could not inspect spreadsheet (${metaRes.status}): ${text.slice(0, 180)}`);
      }
      const meta = (await metaRes.json()) as { sheets?: Array<{ properties?: { title?: string } }> };
      const existingTabs = new Set((meta.sheets || []).map((s) => s.properties?.title || ''));
      const missingTabs = SHEET_TABS.filter((t) => !existingTabs.has(t));
      if (missingTabs.length > 0) {
        const batchRes = await googleSheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
          googleToken,
          {
            method: 'POST',
            body: JSON.stringify({
              requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
            }),
          }
        );
        if (!batchRes.ok) {
          throw new Error(`Failed creating missing tabs (${batchRes.status}).`);
        }
      }

      const dataByTab = await sheetTabData();
      const tabCounts: Record<string, number> = {};
      const conflicts: SheetSyncConflict[] = [];
      for (const tab of SHEET_TABS) {
        const result = await syncTabUpsert(spreadsheetId, tab, dataByTab[tab], googleToken);
        tabCounts[tab] = result.count;
        conflicts.push(...result.conflicts);
      }

      const durationMs = Date.now() - started;
      cfg.lastSyncedAt = new Date().toISOString();
      cfg.lastTestOk = true;
      cfg.lastError = '';
      cfg.tabCounts = tabCounts;
      cfg.history.unshift({
        id: crypto.randomUUID(),
        spreadsheetId,
        status: 'success',
        syncedBy: req.user!.name,
        tabCounts,
        errorMessage: '',
        durationMs,
        createdAt: new Date().toISOString(),
      });
      cfg.history = cfg.history.slice(0, 50);
      if (useSb) {
        await sbSaveSheetSyncConfig(cfg);
        await sbAppendSheetSyncLog({
          spreadsheetId,
          status: 'success',
          syncedBy: req.user!.name,
          tabCounts,
          errorMessage: '',
          durationMs,
        }).catch(() => undefined);
        await sbAppendAudit({
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'sheets_synced',
          entityType: 'integration',
          entityId: spreadsheetId,
          details: `Synced 11 tabs to Google Sheets in ${durationMs}ms`,
        }).catch(() => undefined);
      } else {
        appendAudit(state!, {
          actorId: req.user!.id,
          actorName: req.user!.name,
          actorRole: req.user!.role,
          action: 'sheets_synced',
          entityType: 'integration',
          entityId: spreadsheetId,
          details: `Synced 11 tabs to Google Sheets in ${durationMs}ms`,
        });
        saveStore(state!);
      }
      res.json({ ok: true, tabCounts, conflicts, durationMs, config: cfg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sheets sync failed.';
      const durationMs = Date.now() - started;
      cfg.lastError = msg;
      cfg.history.unshift({
        id: crypto.randomUUID(),
        spreadsheetId,
        status: 'error',
        syncedBy: req.user!.name,
        tabCounts: {},
        errorMessage: msg,
        durationMs,
        createdAt: new Date().toISOString(),
      });
      cfg.history = cfg.history.slice(0, 50);
      if (useSb) {
        await sbSaveSheetSyncConfig(cfg).catch(() => undefined);
        await sbAppendSheetSyncLog({
          spreadsheetId,
          status: 'error',
          syncedBy: req.user!.name,
          tabCounts: {},
          errorMessage: msg,
          durationMs,
        }).catch(() => undefined);
      } else {
        saveStore(state!);
      }
      res.status(502).json({ ok: false, error: msg, config: cfg });
    }
  });
}
