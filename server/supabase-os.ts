import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AuthUser,
  Customer,
  Expense,
  ExpenseCategory,
  GoogleSheetsConfig,
  GoogleSheetsSyncLogEntry,
  Supplier,
  SupplierQuote,
  SupplierQuoteStatus,
  SupplierVerificationStatus,
  WarrantyClaim,
  WarrantyStatus,
  WarrantyType,
} from '../src/types.ts';
import { defaultGoogleSheetsConfig, defaultSecurityPolicy, type SecurityPolicy } from './store.ts';
import { isSupabaseConfigured, sbAppendAudit } from './supabase.ts';

function getEnv(name: string): string {
  return (process.env[name] || '').trim();
}

function getAdminClient(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured');
  }
  const key = getEnv('SUPABASE_SERVICE_ROLE_KEY') || getEnv('SUPABASE_SECRET_KEY');
  return createClient(getEnv('SUPABASE_URL').replace(/\/+$/, ''), key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function uuidOrNull(v: string | null | undefined): string | null {
  return v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
}

async function getActorNames(admin: SupabaseClient): Promise<Map<string, string>> {
  const { data } = await admin.from('profiles').select('id, full_name');
  const map = new Map<string, string>();
  if (Array.isArray(data)) {
    for (const r of data as Array<{ id: string; full_name: string }>) map.set(r.id, r.full_name);
  }
  return map;
}

// --- Customers ---
function mapCustomer(row: Record<string, unknown>, names: Map<string, string>): Customer {
  const cb = typeof row.created_by === 'string' ? row.created_by : '';
  return {
    id: String(row.id),
    leadId: row.lead_id ? String(row.lead_id) : null,
    companyName: String(row.company_name || ''),
    contactName: String(row.contact_name || ''),
    phone: String(row.phone || ''),
    email: String(row.email || ''),
    location: String(row.location || ''),
    industry: String(row.industry || ''),
    taxId: String(row.tax_id || ''),
    notes: String(row.notes || ''),
    createdBy: cb ? names.get(cb) || 'Team member' : 'Team member',
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export async function sbListCustomers(): Promise<Customer[]> {
  const admin = getAdminClient();
  const [res, names] = await Promise.all([
    admin.from('customers').select('*').order('updated_at', { ascending: false }),
    getActorNames(admin),
  ]);
  if (res.error) throw new Error(res.error.message);
  return ((res.data || []) as Record<string, unknown>[]).map((r) => mapCustomer(r, names));
}

export async function sbCreateCustomer(
  input: Omit<Customer, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  actor: AuthUser
): Promise<Customer> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('customers')
    .insert({
      lead_id: uuidOrNull(input.leadId),
      company_name: input.companyName,
      contact_name: input.contactName,
      phone: input.phone,
      email: input.email,
      location: input.location,
      industry: input.industry,
      tax_id: input.taxId,
      notes: input.notes,
      created_by: uuidOrNull(actor.id),
    })
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'Failed creating customer');
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'customer_created',
    entityType: 'customer',
    entityId: String((data as Record<string, unknown>).id),
    details: `Created customer ${input.companyName}`,
  });
  return mapCustomer(data as Record<string, unknown>, new Map([[actor.id, actor.name]]));
}

export async function sbDeleteCustomer(id: string, actor: AuthUser): Promise<boolean> {
  const admin = getAdminClient();
  const { data } = await admin.from('customers').select('company_name').eq('id', id).maybeSingle();
  if (!data) return false;
  const { error } = await admin.from('customers').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'customer_deleted',
    entityType: 'customer',
    entityId: id,
    details: `Deleted customer ${String((data as { company_name?: string }).company_name || id)}`,
  });
  return true;
}

// --- Suppliers ---
function mapSupplier(row: Record<string, unknown>): Supplier {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    contactPerson: String(row.contact_person || ''),
    phone: String(row.phone || ''),
    email: String(row.email || ''),
    country: String(row.country || ''),
    city: String(row.city || ''),
    categories: String(row.categories || ''),
    leadTimeDays: Number(row.lead_time_days) || 0,
    verification: (row.verification as SupplierVerificationStatus) || 'unverified',
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export async function sbListSuppliers(): Promise<Supplier[]> {
  const admin = getAdminClient();
  const { data, error } = await admin.from('suppliers').select('*').order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data || []) as Record<string, unknown>[]).map(mapSupplier);
}

export async function sbCreateSupplier(
  input: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>,
  actor: AuthUser
): Promise<Supplier> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('suppliers')
    .insert({
      name: input.name,
      contact_person: input.contactPerson,
      phone: input.phone,
      email: input.email,
      country: input.country,
      city: input.city,
      categories: input.categories,
      lead_time_days: input.leadTimeDays,
      verification: input.verification,
      notes: input.notes,
    })
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'Failed creating supplier');
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'supplier_created',
    entityType: 'supplier',
    entityId: String((data as Record<string, unknown>).id),
    details: `Added supplier ${input.name}`,
  });
  return mapSupplier(data as Record<string, unknown>);
}

export async function sbDeleteSupplier(id: string, actor: AuthUser): Promise<boolean> {
  const admin = getAdminClient();
  const { data } = await admin.from('suppliers').select('name').eq('id', id).maybeSingle();
  if (!data) return false;
  const { error } = await admin.from('suppliers').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'supplier_deleted',
    entityType: 'supplier',
    entityId: id,
    details: `Deleted supplier ${String((data as { name?: string }).name || id)}`,
  });
  return true;
}

// --- Supplier Quotes ---
function mapSupplierQuote(row: Record<string, unknown>, names: Map<string, string>): SupplierQuote {
  const cb = typeof row.created_by === 'string' ? row.created_by : '';
  return {
    id: String(row.id),
    referenceNumber: String(row.reference_number || ''),
    supplierId: row.supplier_id ? String(row.supplier_id) : null,
    supplierName: String(row.supplier_name || ''),
    productId: row.product_id ? String(row.product_id) : null,
    productName: String(row.product_name || ''),
    moq: Math.max(1, Number(row.moq) || 1),
    unitCostUgx: Number(row.unit_cost_ugx) || 0,
    freightCostUgx: Number(row.freight_cost_ugx) || 0,
    customsTaxUgx: Number(row.customs_tax_ugx) || 0,
    localDeliveryUgx: Number(row.local_delivery_ugx) || 0,
    landedUnitCostUgx: Number(row.landed_unit_cost_ugx) || 0,
    leadTimeDays: Number(row.lead_time_days) || 0,
    validUntil: row.valid_until ? String(row.valid_until) : null,
    status: (row.status as SupplierQuoteStatus) || 'received',
    notes: String(row.notes || ''),
    createdBy: cb ? names.get(cb) || 'Admin' : 'Admin',
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export async function sbListSupplierQuotes(): Promise<SupplierQuote[]> {
  const admin = getAdminClient();
  const [res, names] = await Promise.all([
    admin.from('supplier_quotes').select('*').order('created_at', { ascending: false }),
    getActorNames(admin),
  ]);
  if (res.error) throw new Error(res.error.message);
  return ((res.data || []) as Record<string, unknown>[]).map((r) => mapSupplierQuote(r, names));
}

export async function sbCreateSupplierQuote(
  input: Omit<SupplierQuote, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  actor: AuthUser
): Promise<SupplierQuote> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('supplier_quotes')
    .insert({
      reference_number: input.referenceNumber,
      supplier_id: uuidOrNull(input.supplierId),
      supplier_name: input.supplierName,
      product_id: uuidOrNull(input.productId),
      product_name: input.productName,
      moq: input.moq,
      unit_cost_ugx: input.unitCostUgx,
      freight_cost_ugx: input.freightCostUgx,
      customs_tax_ugx: input.customsTaxUgx,
      local_delivery_ugx: input.localDeliveryUgx,
      landed_unit_cost_ugx: input.landedUnitCostUgx,
      lead_time_days: input.leadTimeDays,
      valid_until: input.validUntil,
      status: input.status,
      notes: input.notes,
      created_by: uuidOrNull(actor.id),
    })
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'Failed creating supplier quote');
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'supplier_quote_created',
    entityType: 'supplier_quote',
    entityId: String((data as Record<string, unknown>).id),
    details: `${input.referenceNumber} from ${input.supplierName} — landed UGX ${input.landedUnitCostUgx.toLocaleString()}`,
  });
  return mapSupplierQuote(data as Record<string, unknown>, new Map([[actor.id, actor.name]]));
}

// --- Expenses ---
function mapExpense(row: Record<string, unknown>, names: Map<string, string>): Expense {
  const cb = typeof row.created_by === 'string' ? row.created_by : '';
  const ab = typeof row.approved_by === 'string' ? row.approved_by : '';
  return {
    id: String(row.id),
    title: String(row.title || ''),
    category: (row.category as ExpenseCategory) || 'operations',
    amountUgx: Number(row.amount_ugx) || 0,
    orderId: row.order_id ? String(row.order_id) : null,
    supplierId: row.supplier_id ? String(row.supplier_id) : null,
    paymentMethod: String(row.payment_method || ''),
    reference: String(row.reference || ''),
    incurredDate: String(row.incurred_date || new Date().toISOString()),
    notes: String(row.notes || ''),
    approvedBy: ab ? names.get(ab) || 'Admin' : null,
    createdBy: cb ? names.get(cb) || 'Admin' : 'Admin',
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export async function sbListExpenses(): Promise<Expense[]> {
  const admin = getAdminClient();
  const [res, names] = await Promise.all([
    admin.from('expenses').select('*').order('incurred_date', { ascending: false }),
    getActorNames(admin),
  ]);
  if (res.error) throw new Error(res.error.message);
  return ((res.data || []) as Record<string, unknown>[]).map((r) => mapExpense(r, names));
}

export async function sbCreateExpense(
  input: Omit<Expense, 'id' | 'approvedBy' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  actor: AuthUser
): Promise<Expense> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('expenses')
    .insert({
      title: input.title,
      category: input.category,
      amount_ugx: input.amountUgx,
      order_id: uuidOrNull(input.orderId),
      supplier_id: uuidOrNull(input.supplierId),
      payment_method: input.paymentMethod,
      reference: input.reference,
      incurred_date: input.incurredDate,
      notes: input.notes,
      approved_by: uuidOrNull(actor.id),
      created_by: uuidOrNull(actor.id),
    })
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'Failed recording expense');
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'expense_recorded',
    entityType: 'expense',
    entityId: String((data as Record<string, unknown>).id),
    details: `${input.title} (${input.category}) — UGX ${input.amountUgx.toLocaleString()}`,
  });
  return mapExpense(data as Record<string, unknown>, new Map([[actor.id, actor.name]]));
}

// --- Warranty Claims ---
function mapWarranty(row: Record<string, unknown>, names: Map<string, string>): WarrantyClaim {
  const cb = typeof row.created_by === 'string' ? row.created_by : '';
  return {
    id: String(row.id),
    ticketNumber: String(row.ticket_number || ''),
    type: (row.type as WarrantyType) || 'warranty',
    status: (row.status as WarrantyStatus) || 'open',
    orderId: row.order_id ? String(row.order_id) : null,
    customerId: row.customer_id ? String(row.customer_id) : null,
    customerName: String(row.customer_name || ''),
    productId: row.product_id ? String(row.product_id) : null,
    productName: String(row.product_name || ''),
    serialNumber: String(row.serial_number || ''),
    issueSummary: String(row.issue_summary || ''),
    resolutionNotes: String(row.resolution_notes || ''),
    reportedAt: String(row.reported_at || new Date().toISOString()),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    createdBy: cb ? names.get(cb) || 'Team member' : 'Team member',
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export async function sbListWarrantyClaims(): Promise<WarrantyClaim[]> {
  const admin = getAdminClient();
  const [res, names] = await Promise.all([
    admin.from('warranty_claims').select('*').order('reported_at', { ascending: false }),
    getActorNames(admin),
  ]);
  if (res.error) throw new Error(res.error.message);
  return ((res.data || []) as Record<string, unknown>[]).map((r) => mapWarranty(r, names));
}

export async function sbCreateWarrantyClaim(
  input: Omit<WarrantyClaim, 'id' | 'createdBy' | 'updatedAt'>,
  actor: AuthUser
): Promise<WarrantyClaim> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('warranty_claims')
    .insert({
      ticket_number: input.ticketNumber,
      type: input.type,
      status: input.status,
      order_id: uuidOrNull(input.orderId),
      customer_id: uuidOrNull(input.customerId),
      customer_name: input.customerName,
      product_id: uuidOrNull(input.productId),
      product_name: input.productName,
      serial_number: input.serialNumber,
      issue_summary: input.issueSummary,
      resolution_notes: input.resolutionNotes,
      reported_at: input.reportedAt,
      resolved_at: input.resolvedAt,
      created_by: uuidOrNull(actor.id),
    })
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'Failed creating service ticket');
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'warranty_claim_created',
    entityType: 'warranty_claim',
    entityId: String((data as Record<string, unknown>).id),
    details: `Opened ${input.ticketNumber} (${input.type}) for ${input.customerName}`,
  });
  return mapWarranty(data as Record<string, unknown>, new Map([[actor.id, actor.name]]));
}

export async function sbUpdateWarrantyClaim(
  id: string,
  patch: Partial<{ status: WarrantyStatus; resolutionNotes: string }>,
  actor: AuthUser
): Promise<WarrantyClaim | null> {
  const admin = getAdminClient();
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) {
    update.status = patch.status;
    if (patch.status === 'resolved' || patch.status === 'closed') {
      update.resolved_at = new Date().toISOString();
    }
  }
  if (patch.resolutionNotes !== undefined) update.resolution_notes = patch.resolutionNotes;
  const { data, error } = await admin.from('warranty_claims').update(update).eq('id', id).select().maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'warranty_claim_updated',
    entityType: 'warranty_claim',
    entityId: id,
    details: `Updated warranty ticket to ${patch.status || 'modified'}`,
  });
  const names = await getActorNames(admin);
  return mapWarranty(data as Record<string, unknown>, names);
}

// --- Security Policy & Sheet Sync Config ---
export async function sbGetSecurityPolicy(): Promise<SecurityPolicy> {
  const admin = getAdminClient();
  const { data } = await admin.from('business_security_policy').select('*').eq('id', 'default').maybeSingle();
  if (!data) return defaultSecurityPolicy();
  const r = data as Record<string, unknown>;
  return {
    requireMfaForSuperAdmin: r.require_mfa_for_super_admin !== false,
    sessionTimeoutMinutes: Number(r.session_timeout_minutes) || 60 * 24 * 7,
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

export async function sbSaveSecurityPolicy(patch: Partial<SecurityPolicy>): Promise<SecurityPolicy> {
  const admin = getAdminClient();
  const current = await sbGetSecurityPolicy();
  const next: SecurityPolicy = {
    requireMfaForSuperAdmin: patch.requireMfaForSuperAdmin ?? current.requireMfaForSuperAdmin,
    sessionTimeoutMinutes: patch.sessionTimeoutMinutes ?? current.sessionTimeoutMinutes,
    updatedAt: new Date().toISOString(),
  };
  const { error } = await admin.from('business_security_policy').upsert({
    id: 'default',
    require_mfa_for_super_admin: next.requireMfaForSuperAdmin,
    session_timeout_minutes: next.sessionTimeoutMinutes,
    updated_at: next.updatedAt,
  });
  if (error) throw new Error(error.message);
  return next;
}

export async function sbGetSheetSyncConfig(): Promise<GoogleSheetsConfig> {
  const admin = getAdminClient();
  const [cfgRes, logRes] = await Promise.all([
    admin.from('sheet_sync_config').select('*').eq('id', 'default').maybeSingle(),
    admin.from('sheet_sync_log').select('*').order('created_at', { ascending: false }).limit(50),
  ]);
  const base = defaultGoogleSheetsConfig();
  const cfg = cfgRes.data as Record<string, unknown> | null;
  const history: GoogleSheetsSyncLogEntry[] = Array.isArray(logRes.data)
    ? (logRes.data as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        spreadsheetId: String(r.spreadsheet_id || ''),
        status: (r.status as 'success' | 'error' | 'test_ok') || 'error',
        syncedBy: String(r.synced_by || ''),
        tabCounts: (r.tab_counts && typeof r.tab_counts === 'object' ? r.tab_counts : {}) as Record<string, number>,
        errorMessage: String(r.error_message || ''),
        durationMs: Number(r.duration_ms) || 0,
        createdAt: String(r.created_at || new Date().toISOString()),
      }))
    : [];
  if (!cfg) return { ...base, history };
  return {
    spreadsheetId: String(cfg.spreadsheet_id || ''),
    spreadsheetTitle: String(cfg.spreadsheet_title || base.spreadsheetTitle),
    spreadsheetUrl: String(cfg.spreadsheet_url || ''),
    autoSyncEnabled: Boolean(cfg.auto_sync_enabled),
    lastSyncedAt: cfg.last_synced_at ? String(cfg.last_synced_at) : null,
    lastTestAt: cfg.last_test_at ? String(cfg.last_test_at) : null,
    lastTestOk: Boolean(cfg.last_test_ok),
    lastError: String(cfg.last_error || ''),
    tabCounts: (cfg.tab_counts && typeof cfg.tab_counts === 'object' ? cfg.tab_counts : {}) as Record<string, number>,
    history,
  };
}

export async function sbSaveSheetSyncConfig(cfg: GoogleSheetsConfig): Promise<void> {
  const admin = getAdminClient();
  await admin.from('sheet_sync_config').upsert({
    id: 'default',
    spreadsheet_id: cfg.spreadsheetId,
    spreadsheet_title: cfg.spreadsheetTitle,
    spreadsheet_url: cfg.spreadsheetUrl,
    auto_sync_enabled: cfg.autoSyncEnabled,
    last_synced_at: cfg.lastSyncedAt,
    last_test_at: cfg.lastTestAt,
    last_test_ok: cfg.lastTestOk,
    last_error: cfg.lastError,
    tab_counts: cfg.tabCounts,
    updated_at: new Date().toISOString(),
  });
}

export async function sbAppendSheetSyncLog(entry: Omit<GoogleSheetsSyncLogEntry, 'id' | 'createdAt'>): Promise<void> {
  const admin = getAdminClient();
  await admin.from('sheet_sync_log').insert({
    spreadsheet_id: entry.spreadsheetId,
    status: entry.status,
    synced_by: entry.syncedBy,
    tab_counts: entry.tabCounts,
    error_message: entry.errorMessage,
    duration_ms: entry.durationMs,
  });
}
