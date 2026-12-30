import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityItem,
  AuthUser,
  CsvImportLeadInput,
  Lead,
  LeadLogEntry,
  LeadStage,
  LogType,
  Product,
  SupplierVerificationStatus,
  UserRole,
} from '../src/types.ts';
import { normalizeEmail, normalizePhone } from './store.ts';

function getEnv(name: string): string {
  return (process.env[name] || '').trim();
}

export function isValidSupabaseApiUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    return parsed.hostname.endsWith('.supabase.co') || parsed.hostname.endsWith('.supabase.in');
  } catch {
    return false;
  }
}

export function isSupabaseConfigured(): boolean {
  const url = getEnv('SUPABASE_URL');
  const anon = getEnv('SUPABASE_ANON_KEY');
  const service = getEnv('SUPABASE_SERVICE_ROLE_KEY') || getEnv('SUPABASE_SECRET_KEY');
  return Boolean(isValidSupabaseApiUrl(url) && anon && service);
}

let cachedUrl = '';
let cachedAnon = '';
let cachedService = '';
let adminClient: SupabaseClient | null = null;
let anonClient: SupabaseClient | null = null;

function getClients(): { admin: SupabaseClient; anon: SupabaseClient } | null {
  if (!isSupabaseConfigured()) return null;
  const url = getEnv('SUPABASE_URL').replace(/\/+$/, '');
  const anonKey = getEnv('SUPABASE_ANON_KEY');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY') || getEnv('SUPABASE_SECRET_KEY');

  if (adminClient && anonClient && cachedUrl === url && cachedAnon === anonKey && cachedService === serviceKey) {
    return { admin: adminClient, anon: anonClient };
  }

  adminClient = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  cachedUrl = url;
  cachedAnon = anonKey;
  cachedService = serviceKey;
  return { admin: adminClient, anon: anonClient };
}

/**
 * Creates a Supabase client scoped strictly to the authenticated user's JWT.
 * Queries executed through this client enforce PostgreSQL Row-Level Security (RLS)
 * rather than bypassing it with the service-role key.
 */
export function createUserScopedClient(accessToken: string): SupabaseClient | null {
  if (!isSupabaseConfigured() || !accessToken) return null;
  const url = getEnv('SUPABASE_URL').replace(/\/+$/, '');
  const anonKey = getEnv('SUPABASE_ANON_KEY');
  return createClient(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function classifyKeyFormat(raw: string): string {
  if (!raw) return 'missing';
  if (raw.startsWith('eyJ') && raw.split('.').length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(raw.split('.')[1]!, 'base64url').toString('utf8')) as { role?: string };
      return `jwt_${String(payload.role || 'unknown').toLowerCase()}`;
    } catch {
      return 'jwt_invalid';
    }
  }
  if (raw.startsWith('sb_publishable_')) return 'sb_publishable';
  if (raw.startsWith('sb_secret_')) return 'sb_secret';
  return 'unrecognized_format';
}

export async function probeSupabaseConnection(): Promise<{
  configured: boolean;
  urlFormat: string;
  anonKeyFormat: string;
  serviceKeyFormat: string;
  reachable: boolean;
  schemaReady: boolean;
  statusCode?: number;
  detail?: string;
}> {
  const url = getEnv('SUPABASE_URL');
  const anon = getEnv('SUPABASE_ANON_KEY');
  const service = getEnv('SUPABASE_SERVICE_ROLE_KEY') || getEnv('SUPABASE_SECRET_KEY');

  let urlFormat = 'missing';
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') urlFormat = 'not_https';
      else if (parsed.hostname.endsWith('.supabase.co') || parsed.hostname.endsWith('.supabase.in')) urlFormat = 'valid_supabase_https';
      else urlFormat = 'custom_https_host';
    } catch {
      urlFormat = 'invalid_url';
    }
  }

  const anonKeyFormat = classifyKeyFormat(anon);
  const serviceKeyFormat = classifyKeyFormat(service);

  if (url && !isValidSupabaseApiUrl(url)) {
    return {
      configured: false,
      urlFormat,
      anonKeyFormat,
      serviceKeyFormat,
      reachable: false,
      schemaReady: false,
      detail: 'SUPABASE_URL must be your Project API URL ending in .supabase.co (from Project Settings → API), not the browser dashboard URL. Using local workspace storage until updated.',
    };
  }

  const clients = getClients();
  if (!clients) {
    return {
      configured: false,
      urlFormat,
      anonKeyFormat,
      serviceKeyFormat,
      reachable: false,
      schemaReady: false,
      detail: 'One or more Supabase environment variables are missing or invalid.',
    };
  }

  try {
    const { error, status } = await clients.admin.from('products').select('id').limit(1);
    if (!error) {
      return {
        configured: true,
        urlFormat,
        anonKeyFormat,
        serviceKeyFormat,
        reachable: true,
        schemaReady: true,
        statusCode: status,
      };
    }
    const msg = error.message || '';
    const missingTable = msg.includes('does not exist') || error.code === '42P01' || error.code === 'PGRST205';
    const isHtmlResponse = status === 200 && urlFormat === 'custom_https_host';
    return {
      configured: true,
      urlFormat,
      anonKeyFormat,
      serviceKeyFormat,
      reachable: !isHtmlResponse && status !== 0 && status !== 401 && status !== 403,
      schemaReady: false,
      statusCode: status,
      detail: isHtmlResponse
        ? 'SUPABASE_URL returned a web page instead of the Supabase API. Use your Project URL ending in .supabase.co from Project Settings → Data API (not the browser dashboard URL).'
        : missingTable
          ? 'Connected to Supabase, but schema tables are missing. Run supabase/schema.sql in SQL Editor.'
          : 'Supabase rejected the request. Double-check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
    };
  } catch {
    return {
      configured: true,
      urlFormat,
      anonKeyFormat,
      serviceKeyFormat,
      reachable: false,
      schemaReady: false,
      detail: 'Could not reach Supabase URL over HTTPS.',
    };
  }
}

interface ProfileRow {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  created_at: string;
}

interface LeadRow {
  id: string;
  company_name: string;
  contact_name: string;
  phone: string;
  email: string;
  location: string;
  industry: string;
  source: string;
  stage: LeadStage;
  product_interest: string;
  estimated_value_ugx: number;
  next_follow_up_at: string | null;
  notes: string;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
}

interface LeadLogRow {
  id: string;
  lead_id: string;
  log_type: LogType;
  summary: string;
  due_date: string | null;
  completed: boolean;
  created_by: string | null;
  created_at: string;
}

interface ProductRow {
  id: string;
  name: string;
  category: string;
  sku: string;
  is_lead_product: boolean;
  unit_price_ugx: number;
  supplier_cost_ugx: number;
  delivery_cost_ugx: number;
  supplier_name: string;
  supplier_verification: SupplierVerificationStatus;
  notes: string;
  updated_at: string;
}

interface AuditRow {
  id: string;
  actor_id: string | null;
  actor_role: UserRole;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

function mapProfile(row: ProfileRow): AuthUser {
  return {
    id: row.id,
    name: row.full_name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  };
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    sku: row.sku,
    isLeadProduct: Boolean(row.is_lead_product),
    unitPriceUgx: Number(row.unit_price_ugx) || 0,
    supplierCostUgx: Number(row.supplier_cost_ugx) || 0,
    deliveryCostUgx: Number(row.delivery_cost_ugx) || 0,
    supplierName: row.supplier_name || '',
    supplierVerification: row.supplier_verification || 'unverified',
    notes: row.notes || '',
    updatedAt: row.updated_at,
  };
}

function mapLog(row: LeadLogRow, actorNameById: Map<string, string>): LeadLogEntry {
  return {
    id: row.id,
    type: row.log_type,
    summary: row.summary,
    dueDate: row.due_date,
    completed: Boolean(row.completed),
    createdBy: (row.created_by && actorNameById.get(row.created_by)) || 'Team member',
    createdAt: row.created_at,
  };
}

function mapLead(row: LeadRow, logs: LeadLogEntry[], actorNameById: Map<string, string>): Lead {
  return {
    id: row.id,
    companyName: row.company_name,
    contactName: row.contact_name || '',
    phone: row.phone || '',
    email: row.email || '',
    location: row.location || '',
    industry: row.industry || '',
    source: row.source || 'Manual entry',
    stage: row.stage,
    productInterest: row.product_interest || 'Handheld Inkjet Batch Printer',
    estimatedValueUgx: Number(row.estimated_value_ugx) || 0,
    nextFollowUpAt: row.next_follow_up_at,
    notes: row.notes || '',
    logs,
    createdBy: (row.owner_id && actorNameById.get(row.owner_id)) || 'Team member',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function requireClients(): { admin: SupabaseClient; anon: SupabaseClient } {
  const clients = getClients();
  if (!clients) {
    throw new Error('Supabase is not configured');
  }
  return clients;
}

export async function sbNeedsSetup(): Promise<boolean> {
  const { admin } = requireClients();
  const { count, error } = await admin.from('profiles').select('id', { count: 'exact', head: true });
  if (error || count === null) {
    console.error('Supabase profile count failed:', error?.message || 'Unexpected non-API response');
    throw new Error('Could not check workspace setup status');
  }
  return count === 0;
}

export async function sbSetupAdmin(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ token: string; user: AuthUser }> {
  const { admin, anon } = requireClients();
  const alreadyHasAdmin = !(await sbNeedsSetup());
  if (alreadyHasAdmin) {
    throw new Error('ALREADY_CONFIGURED');
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.name },
  });
  if (createError || !created.user) {
    console.error('Supabase admin createUser failed:', createError?.message);
    throw new Error(createError?.message || 'Failed to create admin user');
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .insert({
      id: created.user.id,
      full_name: input.name,
      email: input.email,
      role: 'admin',
    })
    .select()
    .single();
  if (profileError || !profile) {
    console.error('Supabase profile insert failed:', profileError?.message);
    throw new Error('Failed to create owner profile');
  }

  const { data: sessionData, error: signInError } = await anon.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });
  if (signInError || !sessionData.session) {
    throw new Error('Owner account created, please sign in now.');
  }

  await sbAppendAudit({
    actorId: created.user.id,
    actorRole: 'admin',
    action: 'admin_setup',
    entityType: 'user',
    entityId: created.user.id,
    details: `Initial admin account claimed for ${input.email}`,
  });

  return {
    token: sessionData.session.access_token,
    user: mapProfile(profile as ProfileRow),
  };
}

export async function sbLogin(email: string, password: string): Promise<{ token: string; user: AuthUser } | null> {
  const { admin, anon } = requireClients();
  const { data, error } = await anon.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    return null;
  }

  let { data: profile } = await admin
    .from('profiles')
    .select('*')
    .eq('id', data.user.id)
    .maybeSingle();

  if (!profile) {
    const countRes = await admin.from('profiles').select('id', { count: 'exact', head: true });
    const role: UserRole = (countRes.count || 0) === 0 ? 'admin' : 'sales';
    const fallbackName =
      typeof data.user.user_metadata?.full_name === 'string' && data.user.user_metadata.full_name.trim()
        ? data.user.user_metadata.full_name.trim()
        : email.split('@')[0] || 'User';
    const inserted = await admin
      .from('profiles')
      .insert({
        id: data.user.id,
        full_name: fallbackName,
        email: data.user.email || email,
        role,
      })
      .select()
      .single();
    profile = inserted.data;
  }

  if (!profile) return null;
  const user = mapProfile(profile as ProfileRow);
  await sbAppendAudit({
    actorId: user.id,
    actorRole: user.role,
    action: 'login',
    entityType: 'session',
    entityId: user.id,
    details: 'Signed in',
  });
  return { token: data.session.access_token, user };
}

export async function sbVerifyToken(token: string): Promise<AuthUser | null> {
  const { admin, anon } = requireClients();
  const { data, error } = await anon.auth.getUser(token);
  if (error || !data.user) return null;

  const { data: profile } = await admin
    .from('profiles')
    .select('*')
    .eq('id', data.user.id)
    .maybeSingle();

  if (!profile) return null;
  return mapProfile(profile as ProfileRow);
}

export async function sbChangePassword(
  userId: string,
  email: string,
  currentPassword: string,
  newPassword: string,
  actorRole: UserRole
): Promise<{ ok: boolean; error?: string }> {
  const { admin, anon } = requireClients();
  const verifyRes = await anon.auth.signInWithPassword({ email, password: currentPassword });
  if (verifyRes.error || !verifyRes.data.user || verifyRes.data.user.id !== userId) {
    return { ok: false, error: 'Current password is incorrect.' };
  }
  const updateRes = await admin.auth.admin.updateUserById(userId, { password: newPassword });
  if (updateRes.error) {
    return { ok: false, error: updateRes.error.message };
  }
  await sbAppendAudit({
    actorId: userId,
    actorRole,
    action: 'password_changed',
    entityType: 'user',
    entityId: userId,
    details: 'User changed their own password',
  });
  return { ok: true };
}

export async function sbAdminResetPassword(
  targetUserId: string,
  newPassword: string,
  actor: AuthUser
): Promise<{ ok: boolean; error?: string; targetRole?: UserRole; targetEmail?: string }> {
  const { admin } = requireClients();
  const { data: profile } = await admin
    .from('profiles')
    .select('id, email, role')
    .eq('id', targetUserId)
    .maybeSingle();
  if (!profile) return { ok: false, error: 'Team member not found.' };
  const targetRole = (profile as { role?: UserRole }).role || 'sales';
  const targetEmail = String((profile as { email?: string }).email || '');
  const updateRes = await admin.auth.admin.updateUserById(targetUserId, { password: newPassword });
  if (updateRes.error) return { ok: false, error: updateRes.error.message };
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'password_reset',
    entityType: 'user',
    entityId: targetUserId,
    details: `Reset password for ${targetEmail || targetUserId}`,
  });
  return { ok: true, targetRole, targetEmail };
}

export async function sbAppendAudit(input: {
  actorId: string | null;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}): Promise<void> {
  const { admin } = requireClients();
  const { error } = await admin.from('audit_log').insert({
    actor_id: input.actorId && /^[0-9a-f-]{36}$/i.test(input.actorId) ? input.actorId : null,
    actor_role: input.actorRole,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId,
    details: input.details,
  });
  if (error) {
    console.error('Supabase audit_log insert failed:', error.message);
  }
}

async function getActorNameMap(admin: SupabaseClient): Promise<Map<string, string>> {
  const { data } = await admin.from('profiles').select('id, full_name');
  const map = new Map<string, string>();
  if (Array.isArray(data)) {
    for (const row of data as Array<{ id: string; full_name: string }>) {
      map.set(row.id, row.full_name);
    }
  }
  return map;
}

export async function sbListProducts(): Promise<Product[]> {
  const { admin } = requireClients();
  const { data, error } = await admin.from('products').select('*').order('is_lead_product', { ascending: false });
  if (error) {
    console.error('Supabase products select failed:', error.message);
    throw new Error('Could not load products');
  }

  if (!data || data.length === 0) {
    const { data: seeded, error: seedError } = await admin
      .from('products')
      .insert({
        name: 'Handheld Inkjet Batch Printer',
        category: 'Coding & Marking',
        sku: 'GVL-TIJ-01',
        is_lead_product: true,
        unit_price_ugx: 0,
        supplier_cost_ugx: 0,
        delivery_cost_ugx: 0,
        supplier_name: '',
        supplier_verification: 'unverified',
        notes: 'Lead product for batch codes, expiry dates, and logos on cartons, bottles, and pouches. Enter real UGX costs and selling price when supplier quotes are confirmed.',
      })
      .select()
      .single();
    if (seedError || !seeded) {
      return [];
    }
    return [mapProduct(seeded as ProductRow)];
  }

  return (data as ProductRow[]).map(mapProduct);
}

export async function sbUpdateProduct(
  id: string,
  patch: Partial<{
    unitPriceUgx: number;
    supplierCostUgx: number;
    deliveryCostUgx: number;
    supplierName: string;
    supplierVerification: SupplierVerificationStatus;
    notes: string;
  }>,
  actor: AuthUser
): Promise<Product | null> {
  const { admin } = requireClients();
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.unitPriceUgx !== undefined) update.unit_price_ugx = patch.unitPriceUgx;
  if (patch.supplierCostUgx !== undefined) update.supplier_cost_ugx = patch.supplierCostUgx;
  if (patch.deliveryCostUgx !== undefined) update.delivery_cost_ugx = patch.deliveryCostUgx;
  if (patch.supplierName !== undefined) update.supplier_name = patch.supplierName;
  if (patch.supplierVerification !== undefined) update.supplier_verification = patch.supplierVerification;
  if (patch.notes !== undefined) update.notes = patch.notes;

  const { data, error } = await admin.from('products').update(update).eq('id', id).select().maybeSingle();
  if (error) {
    console.error('Supabase product update failed:', error.message);
    throw new Error('Could not update product pricing');
  }
  if (!data) return null;
  const prod = mapProduct(data as ProductRow);
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'product_updated',
    entityType: 'product',
    entityId: prod.id,
    details: `Updated price/costs for ${prod.name} (UGX ${prod.unitPriceUgx.toLocaleString()})`,
  });
  return prod;
}

export async function sbListLeads(): Promise<Lead[]> {
  const { admin } = requireClients();
  const [leadsRes, logsRes, actorNames] = await Promise.all([
    admin.from('leads').select('*').order('updated_at', { ascending: false }),
    admin.from('lead_logs').select('*').order('created_at', { ascending: false }),
    getActorNameMap(admin),
  ]);

  if (leadsRes.error) {
    console.error('Supabase leads select failed:', leadsRes.error.message);
    throw new Error('Could not load leads');
  }

  const logsByLead = new Map<string, LeadLogEntry[]>();
  if (Array.isArray(logsRes.data)) {
    for (const row of logsRes.data as LeadLogRow[]) {
      const list = logsByLead.get(row.lead_id) || [];
      list.push(mapLog(row, actorNames));
      logsByLead.set(row.lead_id, list);
    }
  }

  return ((leadsRes.data || []) as LeadRow[]).map((row) =>
    mapLead(row, logsByLead.get(row.id) || [], actorNames)
  );
}

export async function sbCreateLead(
  input: {
    companyName: string;
    contactName: string;
    phone: string;
    email: string;
    location: string;
    industry: string;
    source: string;
    stage: LeadStage;
    productInterest: string;
    estimatedValueUgx: number;
    nextFollowUpAt: string | null;
    notes: string;
  },
  actor: AuthUser
): Promise<Lead> {
  const { admin } = requireClients();
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from('leads')
    .insert({
      company_name: input.companyName,
      contact_name: input.contactName,
      phone: input.phone,
      email: input.email,
      location: input.location,
      industry: input.industry,
      source: input.source,
      stage: input.stage,
      product_interest: input.productInterest,
      estimated_value_ugx: input.estimatedValueUgx,
      next_follow_up_at: input.nextFollowUpAt,
      notes: input.notes,
      owner_id: /^[0-9a-f-]{36}$/i.test(actor.id) ? actor.id : null,
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();
  if (error || !data) {
    console.error('Supabase lead insert failed:', error?.message);
    throw new Error('Could not create lead');
  }
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'lead_created',
    entityType: 'lead',
    entityId: (data as LeadRow).id,
    details: `Created ${input.companyName}`,
  });
  return mapLead(data as LeadRow, [], new Map([[actor.id, actor.name]]));
}

export async function sbUpdateLead(
  id: string,
  patch: Partial<{
    companyName: string;
    contactName: string;
    phone: string;
    email: string;
    location: string;
    industry: string;
    source: string;
    stage: LeadStage;
    productInterest: string;
    estimatedValueUgx: number;
    nextFollowUpAt: string | null;
    notes: string;
  }>,
  actor: AuthUser
): Promise<Lead | null> {
  const { admin } = requireClients();
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.companyName !== undefined) update.company_name = patch.companyName;
  if (patch.contactName !== undefined) update.contact_name = patch.contactName;
  if (patch.phone !== undefined) update.phone = patch.phone;
  if (patch.email !== undefined) update.email = patch.email;
  if (patch.location !== undefined) update.location = patch.location;
  if (patch.industry !== undefined) update.industry = patch.industry;
  if (patch.source !== undefined) update.source = patch.source;
  if (patch.stage !== undefined) update.stage = patch.stage;
  if (patch.productInterest !== undefined) update.product_interest = patch.productInterest;
  if (patch.estimatedValueUgx !== undefined) update.estimated_value_ugx = patch.estimatedValueUgx;
  if (patch.nextFollowUpAt !== undefined) update.next_follow_up_at = patch.nextFollowUpAt;
  if (patch.notes !== undefined) update.notes = patch.notes;

  const { data, error } = await admin.from('leads').update(update).eq('id', id).select().maybeSingle();
  if (error) {
    console.error('Supabase lead update failed:', error.message);
    throw new Error('Could not update lead');
  }
  if (!data) return null;
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'lead_updated',
    entityType: 'lead',
    entityId: id,
    details: `Updated ${(data as LeadRow).company_name}`,
  });
  const leads = await sbListLeads();
  return leads.find((l) => l.id === id) || null;
}

export async function sbDeleteLead(id: string, actor: AuthUser): Promise<boolean> {
  const { admin } = requireClients();
  const { data: existing } = await admin.from('leads').select('company_name').eq('id', id).maybeSingle();
  if (!existing) return false;
  const { error } = await admin.from('leads').delete().eq('id', id);
  if (error) {
    console.error('Supabase lead delete failed:', error.message);
    throw new Error('Could not delete lead');
  }
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'lead_deleted',
    entityType: 'lead',
    entityId: id,
    details: `Deleted ${(existing as { company_name: string }).company_name}`,
  });
  return true;
}

export async function sbAddLeadLog(
  leadId: string,
  input: { type: LogType; summary: string; dueDate: string | null },
  actor: AuthUser
): Promise<Lead | null> {
  const { admin } = requireClients();
  const { error } = await admin.from('lead_logs').insert({
    lead_id: leadId,
    log_type: input.type,
    summary: input.summary,
    due_date: input.dueDate,
    completed: input.type !== 'followup',
    created_by: /^[0-9a-f-]{36}$/i.test(actor.id) ? actor.id : null,
  });
  if (error) {
    console.error('Supabase lead_logs insert failed:', error.message);
    throw new Error('Could not save log entry');
  }
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.type === 'followup' && input.dueDate) update.next_follow_up_at = input.dueDate;
  await admin.from('leads').update(update).eq('id', leadId);
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'lead_log_added',
    entityType: 'lead',
    entityId: leadId,
    details: `Added ${input.type} entry`,
  });
  const leads = await sbListLeads();
  return leads.find((l) => l.id === leadId) || null;
}

export async function sbToggleFollowUp(
  leadId: string,
  logId: string,
  completed: boolean,
  actor: AuthUser
): Promise<Lead | null> {
  const { admin } = requireClients();
  const { error } = await admin
    .from('lead_logs')
    .update({ completed })
    .eq('id', logId)
    .eq('lead_id', leadId);
  if (error) {
    console.error('Supabase follow-up toggle failed:', error.message);
    throw new Error('Could not update follow-up');
  }
  await admin.from('leads').update({ updated_at: new Date().toISOString() }).eq('id', leadId);
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'followup_toggled',
    entityType: 'lead',
    entityId: leadId,
    details: `Marked follow-up ${completed ? 'done' : 'open'}`,
  });
  const leads = await sbListLeads();
  return leads.find((l) => l.id === leadId) || null;
}

export async function sbImportLeads(
  rows: Array<{
    companyName: string;
    contactName: string;
    phone: string;
    email: string;
    location: string;
    industry: string;
    source: string;
    stage: LeadStage;
    productInterest: string;
    estimatedValueUgx: number;
    nextFollowUpAt: string | null;
    notes: string;
  }>,
  skipDuplicates: boolean,
  actor: AuthUser
): Promise<{ importedCount: number; skippedDuplicates: number; skippedEmpty: number }> {
  const { admin } = requireClients();
  const existing = await sbListLeads();
  const existingPhones = new Set(existing.map((l) => normalizePhone(l.phone)).filter((p) => p.length >= 7));
  const existingEmails = new Set(existing.map((l) => normalizeEmail(l.email)).filter((e) => e.includes('@')));
  const existingPairs = new Set(
    existing
      .filter((l) => l.companyName.trim())
      .map((l) => `${l.companyName.trim().toLowerCase()}|${l.contactName.trim().toLowerCase()}`)
  );

  const toInsert: Array<Record<string, unknown>> = [];
  let skippedDuplicates = 0;
  let skippedEmpty = 0;
  const now = new Date().toISOString();

  for (const r of rows) {
    if (!r.companyName && !r.contactName) {
      skippedEmpty += 1;
      continue;
    }
    const normPhone = normalizePhone(r.phone);
    const normEmail = normalizeEmail(r.email);
    const pairKey = `${(r.companyName || r.contactName).toLowerCase()}|${r.contactName.toLowerCase()}`;
    const isDup =
      (normPhone.length >= 7 && existingPhones.has(normPhone)) ||
      (normEmail.includes('@') && existingEmails.has(normEmail)) ||
      existingPairs.has(pairKey);

    if (skipDuplicates && isDup) {
      skippedDuplicates += 1;
      continue;
    }

    toInsert.push({
      company_name: r.companyName || r.contactName,
      contact_name: r.contactName,
      phone: r.phone,
      email: r.email,
      location: r.location,
      industry: r.industry,
      source: r.source,
      stage: r.stage,
      product_interest: r.productInterest,
      estimated_value_ugx: r.estimatedValueUgx,
      next_follow_up_at: r.nextFollowUpAt,
      notes: r.notes,
      owner_id: /^[0-9a-f-]{36}$/i.test(actor.id) ? actor.id : null,
      created_at: now,
      updated_at: now,
    });
    if (normPhone.length >= 7) existingPhones.add(normPhone);
    if (normEmail.includes('@')) existingEmails.add(normEmail);
    existingPairs.add(pairKey);
  }

  if (toInsert.length > 0) {
    const { error } = await admin.from('leads').insert(toInsert);
    if (error) {
      console.error('Supabase batch import failed:', error.message);
      throw new Error('Failed to import leads into Supabase');
    }
  }

  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'csv_import',
    entityType: 'lead',
    entityId: 'batch',
    details: `Imported ${toInsert.length}, skipped ${skippedDuplicates} duplicates, ${skippedEmpty} empty`,
  });

  return { importedCount: toInsert.length, skippedDuplicates, skippedEmpty };
}

export async function sbDeduplicateLeads(
  pairs: Array<{ keepId: string; removeIds: string[] }>,
  actor: AuthUser
): Promise<{ mergedGroups: number; removedCount: number }> {
  const { admin } = requireClients();
  const leads = await sbListLeads();
  const byId = new Map(leads.map((l) => [l.id, l]));
  let removedCount = 0;

  for (const pair of pairs) {
    const keep = byId.get(pair.keepId);
    if (!keep) continue;
    let mergedPhone = keep.phone;
    let mergedEmail = keep.email;
    let mergedLocation = keep.location;
    let mergedIndustry = keep.industry;
    let mergedValue = keep.estimatedValueUgx;
    let mergedFollowUp = keep.nextFollowUpAt;
    let mergedNotes = keep.notes;

    for (const remId of pair.removeIds) {
      const rem = byId.get(remId);
      if (!rem) continue;
      if (!mergedPhone && rem.phone) mergedPhone = rem.phone;
      if (!mergedEmail && rem.email) mergedEmail = rem.email;
      if (!mergedLocation && rem.location) mergedLocation = rem.location;
      if (!mergedIndustry && rem.industry) mergedIndustry = rem.industry;
      if (!mergedValue && rem.estimatedValueUgx) mergedValue = rem.estimatedValueUgx;
      if (!mergedFollowUp && rem.nextFollowUpAt) mergedFollowUp = rem.nextFollowUpAt;
      if (rem.notes && !mergedNotes.includes(rem.notes)) {
        mergedNotes = mergedNotes ? `${mergedNotes}\n\nMerged note: ${rem.notes}` : rem.notes;
      }
      await admin.from('lead_logs').update({ lead_id: keep.id }).eq('lead_id', remId);
      await admin.from('leads').delete().eq('id', remId);
      removedCount += 1;
    }

    await admin
      .from('leads')
      .update({
        phone: mergedPhone,
        email: mergedEmail,
        location: mergedLocation,
        industry: mergedIndustry,
        estimated_value_ugx: mergedValue,
        next_follow_up_at: mergedFollowUp,
        notes: mergedNotes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', keep.id);
  }

  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'leads_deduplicated',
    entityType: 'lead',
    entityId: 'batch',
    details: `Merged ${pairs.length} groups and removed ${removedCount} duplicates`,
  });

  return { mergedGroups: pairs.length, removedCount };
}

export async function sbRecentActivity(): Promise<ActivityItem[]> {
  const { admin } = requireClients();
  const [auditRes, actorNames] = await Promise.all([
    admin.from('audit_log').select('*').order('created_at', { ascending: false }).limit(12),
    getActorNameMap(admin),
  ]);
  if (auditRes.error || !Array.isArray(auditRes.data)) return [];
  return (auditRes.data as AuditRow[]).map((row) => ({
    id: row.id,
    actorName: (row.actor_id && actorNames.get(row.actor_id)) || 'Team member',
    action: row.details || row.action.replace(/_/g, ' '),
    target: row.entity_type,
    category: row.entity_type === 'product' ? 'product' : row.entity_type === 'session' || row.entity_type === 'user' ? 'auth' : 'lead',
    createdAt: row.created_at,
  }));
}

function isConfirmedOrderRow(row: Record<string, unknown>): boolean {
  const status = typeof row.status === 'string' ? row.status.toLowerCase() : '';
  if (status === 'paid' || status === 'dispatched' || status === 'delivered') return true;
  if (status === 'cancelled') return false;
  const payStatus = typeof row.payment_status === 'string' ? row.payment_status.toLowerCase() : '';
  return /paid|completed|success/.test(payStatus);
}

function orderRowRevenueUgx(row: Record<string, unknown>): number {
  const computed = (Number(row.quantity) || 0) * (Number(row.unit_price_ugx) || 0);
  if (computed > 0) return computed;
  const legacyTotal = row.total_amount ?? row.total;
  return legacyTotal !== undefined && legacyTotal !== null ? Math.max(0, Number(legacyTotal) || 0) : 0;
}

export async function sbOrdersTotals(): Promise<{ ordersCount: number; totalSalesUgx: number }> {
  const { admin } = requireClients();
  const { data, error } = await admin.from('orders').select('*').limit(500);
  if (error || !Array.isArray(data)) return { ordersCount: 0, totalSalesUgx: 0 };
  const confirmed = (data as Record<string, unknown>[]).filter(isConfirmedOrderRow);
  let totalSalesUgx = 0;
  for (const row of confirmed) {
    totalSalesUgx += orderRowRevenueUgx(row);
  }
  return { ordersCount: confirmed.length, totalSalesUgx };
}

export interface AuthorizedWorkspaceSnapshot {
  storageMode: 'supabase_rls' | 'local_workspace';
  user: {
    name: string;
    role: UserRole;
  };
  metrics: {
    totalSalesUgx: number;
    ordersCount: number;
    pipelineValueUgx: number;
    activeLeadsCount: number;
    totalLeadsCount: number;
    dueTodayCount: number;
    overdueCount: number;
  };
  leads: Array<{
    companyName: string;
    contactName: string;
    location: string;
    industry: string;
    source: string;
    stage: LeadStage;
    productInterest: string;
    estimatedValueUgx: number;
    nextFollowUpAt: string | null;
    notesPreview: string;
    openFollowUps: number;
    recentLogs: Array<{ type: LogType; summary: string; createdAt: string }>;
  }>;
  products: Array<{
    name: string;
    category: string;
    sku: string;
    isLeadProduct: boolean;
    unitPriceUgx: number;
    supplierCostUgx: number;
    deliveryCostUgx: number;
    profitPerUnitUgx: number;
    supplierVerification: SupplierVerificationStatus;
  }>;
  recentAudit?: Array<{
    action: string;
    entityType: string;
    details: string;
    createdAt: string;
  }>;
  sourcesUsed: string[];
  warnings: string[];
}

export async function sbGetAuthorizedSnapshotForUser(
  accessToken: string,
  user: AuthUser
): Promise<AuthorizedWorkspaceSnapshot> {
  const userClient = createUserScopedClient(accessToken);
  if (!userClient) {
    throw new Error('Could not create RLS-scoped Supabase client');
  }

  const warnings: string[] = [];
  const sourcesUsed: string[] = [];

  const [leadsRes, logsRes, productsRes, ordersRes] = await Promise.all([
    userClient.from('leads').select('*').order('updated_at', { ascending: false }).limit(50),
    userClient.from('lead_logs').select('lead_id, log_type, summary, completed, due_date, created_at').order('created_at', { ascending: false }).limit(150),
    userClient.from('products').select('*').order('is_lead_product', { ascending: false }).limit(50),
    userClient.from('orders').select('*').limit(200),
  ]);

  if (leadsRes.error) {
    warnings.push('Leads could not be read under current permissions.');
  }
  if (productsRes.error) {
    warnings.push('Products could not be read under current permissions.');
  }

  const leadRows = ((leadsRes.data || []) as LeadRow[]);
  const logRows = ((logsRes.data || []) as Array<{
    lead_id: string;
    log_type: LogType;
    summary: string;
    completed: boolean;
    due_date: string | null;
    created_at: string;
  }>);
  const productRows = ((productsRes.data || []) as ProductRow[]);
  const orderRows = ((ordersRes.data || []) as Record<string, unknown>[]).filter(isConfirmedOrderRow);

  sourcesUsed.push(`leads (${leadRows.length} rows via RLS)`);
  sourcesUsed.push(`products (${productRows.length} rows via RLS)`);
  if (!ordersRes.error) {
    sourcesUsed.push(`orders (${orderRows.length} confirmed rows via RLS)`);
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 24 * 60 * 60 * 1000 - 1;

  const logsByLead = new Map<string, typeof logRows>();
  for (const log of logRows) {
    const arr = logsByLead.get(log.lead_id) || [];
    arr.push(log);
    logsByLead.set(log.lead_id, arr);
  }

  const activeLeads = leadRows.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
  const pipelineValueUgx = activeLeads.reduce((sum, l) => sum + (Number(l.estimated_value_ugx) || 0), 0);

  let dueTodayCount = 0;
  let overdueCount = 0;
  for (const l of activeLeads) {
    if (l.next_follow_up_at) {
      const ts = new Date(l.next_follow_up_at).getTime();
      if (!Number.isNaN(ts) && ts <= endOfToday) {
        if (ts < startOfToday) overdueCount += 1;
        else dueTodayCount += 1;
      }
    }
    const leadLogs = logsByLead.get(l.id) || [];
    for (const log of leadLogs) {
      if (log.log_type === 'followup' && !log.completed && log.due_date) {
        const ts = new Date(log.due_date).getTime();
        if (!Number.isNaN(ts) && ts <= endOfToday) {
          if (ts < startOfToday) overdueCount += 1;
          else dueTodayCount += 1;
        }
      }
    }
  }

  let totalSalesUgx = 0;
  for (const o of orderRows) {
    totalSalesUgx += orderRowRevenueUgx(o);
  }

  let recentAudit: AuthorizedWorkspaceSnapshot['recentAudit'];
  if (user.role === 'admin') {
    const auditRes = await userClient
      .from('audit_log')
      .select('action, entity_type, details, created_at')
      .order('created_at', { ascending: false })
      .limit(15);
    if (!auditRes.error && Array.isArray(auditRes.data)) {
      recentAudit = (auditRes.data as Array<{
        action: string;
        entity_type: string;
        details: string;
        created_at: string;
      }>).map((row) => ({
        action: row.action,
        entityType: row.entity_type,
        details: row.details.slice(0, 160),
        createdAt: row.created_at,
      }));
      sourcesUsed.push(`audit_log (${recentAudit.length} rows via RLS)`);
    }
  }

  return {
    storageMode: 'supabase_rls',
    user: { name: user.name, role: user.role },
    metrics: {
      totalSalesUgx,
      ordersCount: orderRows.length,
      pipelineValueUgx,
      activeLeadsCount: activeLeads.length,
      totalLeadsCount: leadRows.length,
      dueTodayCount,
      overdueCount,
    },
    leads: leadRows.map((l) => {
      const lLogs = logsByLead.get(l.id) || [];
      return {
        companyName: l.company_name,
        contactName: l.contact_name || '',
        location: l.location || '',
        industry: l.industry || '',
        source: l.source || '',
        stage: l.stage,
        productInterest: l.product_interest || '',
        estimatedValueUgx: Number(l.estimated_value_ugx) || 0,
        nextFollowUpAt: l.next_follow_up_at,
        notesPreview: (l.notes || '').slice(0, 220),
        openFollowUps: lLogs.filter((x) => x.log_type === 'followup' && !x.completed).length,
        recentLogs: lLogs.slice(0, 3).map((x) => ({
          type: x.log_type,
          summary: (x.summary || '').slice(0, 140),
          createdAt: x.created_at,
        })),
      };
    }),
    products: productRows.map((p) => {
      const price = Number(p.unit_price_ugx) || 0;
      const supplier = Number(p.supplier_cost_ugx) || 0;
      const delivery = Number(p.delivery_cost_ugx) || 0;
      return {
        name: p.name,
        category: p.category,
        sku: p.sku,
        isLeadProduct: Boolean(p.is_lead_product),
        unitPriceUgx: price,
        supplierCostUgx: supplier,
        deliveryCostUgx: delivery,
        profitPerUnitUgx: price - supplier - delivery,
        supplierVerification: p.supplier_verification || 'unverified',
      };
    }),
    recentAudit,
    sourcesUsed,
    warnings,
  };
}

export async function sbTestUserScopedAccess(
  accessToken: string,
  user: AuthUser
): Promise<{ ok: boolean; detail: string; latencyMs: number }> {
  const started = Date.now();
  const userClient = createUserScopedClient(accessToken);
  if (!userClient) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      detail: 'User-scoped Supabase client unavailable because Supabase is not validly configured.',
    };
  }
  try {
    const [productsRes, leadsRes, auditRes] = await Promise.all([
      userClient.from('products').select('id', { count: 'exact', head: true }),
      userClient.from('leads').select('id', { count: 'exact', head: true }),
      user.role === 'admin'
        ? userClient.from('audit_log').select('id', { count: 'exact', head: true })
        : Promise.resolve({ error: null, count: null }),
    ]);

    if (productsRes.error || leadsRes.error) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        detail: 'RLS query failed. Confirm supabase/schema.sql policies are applied.',
      };
    }

    const parts = [
      `products=${productsRes.count ?? 0}`,
      `leads=${leadsRes.count ?? 0}`,
    ];
    if (user.role === 'admin' && !auditRes.error) {
      parts.push(`audit_log=${auditRes.count ?? 0}`);
    }
    return {
      ok: true,
      latencyMs: Date.now() - started,
      detail: `Authorized RLS read succeeded for role "${user.role}" (${parts.join(', ')}).`,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      detail: 'Failed to execute authorized RLS read test against Supabase.',
    };
  }
}

export type { CsvImportLeadInput };
