import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ApprovalActionType,
  ApprovalRequest,
  ApprovalStatus,
  AuditEntry,
  AuthUser,
  BusinessSettings,
  DeliveryStatus,
  Order,
  OrderStatus,
  Product,
  SupplierVerificationStatus,
  TeamMember,
  UserRole,
} from '../src/types.ts';
import { defaultBusinessSettings } from './store.ts';
import { isSupabaseConfigured, sbAppendAudit } from './supabase.ts';

function getEnv(name: string): string {
  return (process.env[name] || '').trim();
}

function getAdminClient(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured');
  }
  return createClient(
    getEnv('SUPABASE_URL').replace(/\/+$/, ''),
    getEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

export function orderTotalUgx(order: Pick<Order, 'quantity' | 'unitPriceUgx' | 'deliveryFeeUgx' | 'totalAmount'>): number {
  const computed = (order.quantity || 0) * (order.unitPriceUgx || 0) + (order.deliveryFeeUgx || 0);
  if (computed > 0) return computed;
  return order.totalAmount !== undefined && Number.isFinite(order.totalAmount) ? Math.max(0, order.totalAmount) : 0;
}

function mapOrder(row: Record<string, unknown>, actorNames: Map<string, string>): Order {
  const createdById = typeof row.created_by === 'string' ? row.created_by : '';
  const approvedById = typeof row.approved_by === 'string' ? row.approved_by : '';
  const orderReference = typeof row.order_reference === 'string' ? row.order_reference : undefined;
  const selarReference = typeof row.selar_reference === 'string' ? row.selar_reference : undefined;
  const selarTransactionId = typeof row.selar_transaction_id === 'string' ? row.selar_transaction_id : undefined;
  const paymentStatus = typeof row.payment_status === 'string' ? row.payment_status : undefined;
  const shippingAddress = typeof row.shipping_address === 'string' ? row.shipping_address : undefined;
  const shippingInfo =
    typeof row.shipping_info === 'string' ||
    (row.shipping_info && typeof row.shipping_info === 'object' && !Array.isArray(row.shipping_info))
      ? (row.shipping_info as string | Record<string, unknown>)
      : row.shipping_info === null
        ? null
        : undefined;
  const shippingCost =
    row.shipping_cost !== undefined && row.shipping_cost !== null
      ? Math.max(0, Number(row.shipping_cost) || 0)
      : undefined;
  const rawTotal = row.total_amount ?? row.total;
  const totalAmount =
    rawTotal !== undefined && rawTotal !== null
      ? Math.max(0, Number(rawTotal) || 0)
      : undefined;
  const derivedStatus: OrderStatus =
    (row.status as OrderStatus) ||
    (paymentStatus && /paid|completed|success/i.test(paymentStatus)
      ? 'paid'
      : paymentStatus && /cancel|failed|refund/i.test(paymentStatus)
        ? 'cancelled'
        : paymentStatus
          ? 'awaiting_payment'
          : 'quote');
  return {
    id: String(row.id),
    orderNumber: String(row.order_number || orderReference || `GVL-${String(row.id).slice(0, 6).toUpperCase()}`),
    leadId: row.lead_id ? String(row.lead_id) : null,
    customerId: row.customer_id ? String(row.customer_id) : null,
    customerName: String(row.customer_name || ''),
    customerPhone: String(row.customer_phone || ''),
    customerEmail: String(row.customer_email || ''),
    productId: row.product_id ? String(row.product_id) : null,
    productName: String(row.product_name || ''),
    quantity: Math.max(1, Number(row.quantity) || 1),
    unitPriceUgx: Math.max(0, Number(row.unit_price_ugx) || 0),
    deliveryFeeUgx:
      row.delivery_fee_ugx !== undefined && row.delivery_fee_ugx !== null
        ? Math.max(0, Number(row.delivery_fee_ugx) || 0)
        : shippingCost ?? 0,
    amountPaidUgx: Math.max(0, Number(row.amount_paid_ugx) || 0),
    paymentMethod: String(row.payment_method || (selarReference || selarTransactionId ? 'Selar' : '')),
    paymentReference: String(row.payment_reference || selarReference || selarTransactionId || ''),
    deliveryAddress: String(row.delivery_address || shippingAddress || ''),
    deliveryStatus: (row.delivery_status as DeliveryStatus) || 'pending',
    status: derivedStatus,
    notes: String(row.notes || ''),
    approvedBy: approvedById ? actorNames.get(approvedById) || 'Admin' : null,
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    createdBy: createdById ? actorNames.get(createdById) || 'Team member' : 'Team member',
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
    orderReference,
    selarReference,
    selarTransactionId,
    paymentStatus,
    shippingAddress,
    shippingInfo,
    shippingCost,
    totalAmount,
  };
}

function mapApproval(row: Record<string, unknown>): ApprovalRequest {
  return {
    id: String(row.id),
    actionType: row.action_type as ApprovalActionType,
    title: String(row.title || ''),
    summary: String(row.summary || ''),
    source: row.source === 'ai' ? 'ai' : 'user',
    payload: (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<string, unknown>,
    status: (row.status as ApprovalStatus) || 'pending',
    requestedById: String(row.requested_by || ''),
    requestedByName: String(row.requested_by_name || 'Team member'),
    reviewedById: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedByName: row.reviewed_by_name ? String(row.reviewed_by_name) : null,
    reviewNote: String(row.review_note || ''),
    executionResult: String(row.execution_result || ''),
    createdAt: String(row.created_at || new Date().toISOString()),
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
  };
}

async function getActorNames(admin: SupabaseClient): Promise<Map<string, string>> {
  const { data } = await admin.from('profiles').select('id, full_name');
  const map = new Map<string, string>();
  if (Array.isArray(data)) {
    for (const r of data as Array<{ id: string; full_name: string }>) {
      map.set(r.id, r.full_name);
    }
  }
  return map;
}

// --- Products CRUD ---
export async function sbCreateProduct(
  input: {
    name: string;
    category: string;
    sku: string;
    isLeadProduct: boolean;
    unitPriceUgx: number;
    supplierCostUgx: number;
    deliveryCostUgx: number;
    supplierName: string;
    supplierVerification: SupplierVerificationStatus;
    notes: string;
  },
  actor: AuthUser
): Promise<Product> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('products')
    .insert({
      name: input.name,
      category: input.category,
      sku: input.sku,
      is_lead_product: input.isLeadProduct,
      unit_price_ugx: input.unitPriceUgx,
      supplier_cost_ugx: input.supplierCostUgx,
      delivery_cost_ugx: input.deliveryCostUgx,
      supplier_name: input.supplierName,
      supplier_verification: input.supplierVerification,
      notes: input.notes,
      updated_at: new Date().toISOString(),
    })
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'Could not create product');

  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'product_created',
    entityType: 'product',
    entityId: String(data.id),
    details: `Created product ${input.name} (${input.sku})`,
  });

  return {
    id: String(data.id),
    name: String(data.name),
    category: String(data.category || ''),
    sku: String(data.sku),
    isLeadProduct: Boolean(data.is_lead_product),
    unitPriceUgx: Number(data.unit_price_ugx) || 0,
    supplierCostUgx: Number(data.supplier_cost_ugx) || 0,
    deliveryCostUgx: Number(data.delivery_cost_ugx) || 0,
    supplierName: String(data.supplier_name || ''),
    supplierVerification: (data.supplier_verification as SupplierVerificationStatus) || 'unverified',
    notes: String(data.notes || ''),
    updatedAt: String(data.updated_at),
  };
}

export async function sbDeleteProduct(id: string, actor: AuthUser): Promise<boolean> {
  const admin = getAdminClient();
  const { data: existing } = await admin.from('products').select('name').eq('id', id).maybeSingle();
  if (!existing) return false;
  const { error } = await admin.from('products').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'product_deleted',
    entityType: 'product',
    entityId: id,
    details: `Deleted product ${String((existing as { name: string }).name)}`,
  });
  return true;
}

// --- Orders / Quotations / Payments / Logistics ---
export async function sbListOrders(): Promise<Order[]> {
  const admin = getAdminClient();
  const [res, actorNames] = await Promise.all([
    admin.from('orders').select('*').order('created_at', { ascending: false }),
    getActorNames(admin),
  ]);
  if (res.error) throw new Error(res.error.message);
  return ((res.data || []) as Record<string, unknown>[]).map((r) => mapOrder(r, actorNames));
}

export async function sbCreateOrder(
  input: Omit<Order, 'id' | 'approvedBy' | 'approvedAt' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  actor: AuthUser
): Promise<Order> {
  const admin = getAdminClient();
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from('orders')
    .insert({
      order_number: input.orderNumber,
      lead_id: input.leadId && /^[0-9a-f-]{36}$/i.test(input.leadId) ? input.leadId : null,
      customer_name: input.customerName,
      customer_phone: input.customerPhone,
      customer_email: input.customerEmail,
      product_id: input.productId && /^[0-9a-f-]{36}$/i.test(input.productId) ? input.productId : null,
      product_name: input.productName,
      quantity: input.quantity,
      unit_price_ugx: input.unitPriceUgx,
      delivery_fee_ugx: input.deliveryFeeUgx,
      amount_paid_ugx: input.amountPaidUgx,
      payment_method: input.paymentMethod,
      payment_reference: input.paymentReference,
      delivery_address: input.deliveryAddress,
      delivery_status: input.deliveryStatus,
      status: input.status,
      notes: input.notes,
      created_by: /^[0-9a-f-]{36}$/i.test(actor.id) ? actor.id : null,
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'Could not create order');

  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'order_created',
    entityType: 'order',
    entityId: String(data.id),
    details: `Created ${input.status} ${input.orderNumber} for ${input.customerName}`,
  });

  return mapOrder(data as Record<string, unknown>, new Map([[actor.id, actor.name]]));
}

export async function sbUpdateOrder(
  id: string,
  patch: Partial<{
    status: OrderStatus;
    deliveryStatus: DeliveryStatus;
    amountPaidUgx: number;
    paymentMethod: string;
    paymentReference: string;
    deliveryAddress: string;
    deliveryFeeUgx: number;
    notes: string;
    approvedById: string;
    approvedAt: string;
  }>,
  actor: AuthUser
): Promise<Order | null> {
  const admin = getAdminClient();
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) update.status = patch.status;
  if (patch.deliveryStatus !== undefined) update.delivery_status = patch.deliveryStatus;
  if (patch.amountPaidUgx !== undefined) update.amount_paid_ugx = patch.amountPaidUgx;
  if (patch.paymentMethod !== undefined) update.payment_method = patch.paymentMethod;
  if (patch.paymentReference !== undefined) update.payment_reference = patch.paymentReference;
  if (patch.deliveryAddress !== undefined) update.delivery_address = patch.deliveryAddress;
  if (patch.deliveryFeeUgx !== undefined) update.delivery_fee_ugx = patch.deliveryFeeUgx;
  if (patch.notes !== undefined) update.notes = patch.notes;
  if (patch.approvedById !== undefined && /^[0-9a-f-]{36}$/i.test(patch.approvedById)) {
    update.approved_by = patch.approvedById;
  }
  if (patch.approvedAt !== undefined) update.approved_at = patch.approvedAt;

  const { data, error } = await admin.from('orders').update(update).eq('id', id).select().maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'order_updated',
    entityType: 'order',
    entityId: id,
    details: `Updated order ${String(data.order_number || id)} (status=${String(data.status)}, delivery=${String(data.delivery_status)})`,
  });

  const actorNames = await getActorNames(admin);
  return mapOrder(data as Record<string, unknown>, actorNames);
}

export async function sbDeleteOrder(id: string, actor: AuthUser): Promise<boolean> {
  const admin = getAdminClient();
  const { data: existing } = await admin.from('orders').select('order_number').eq('id', id).maybeSingle();
  if (!existing) return false;
  const { error } = await admin.from('orders').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'order_deleted',
    entityType: 'order',
    entityId: id,
    details: `Deleted order ${String((existing as { order_number: string }).order_number || id)}`,
  });
  return true;
}

// --- Approval Requests ---
export async function sbListApprovals(): Promise<ApprovalRequest[]> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('approval_requests')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data || []) as Record<string, unknown>[]).map(mapApproval);
}

export async function sbCreateApproval(
  input: {
    actionType: ApprovalActionType;
    title: string;
    summary: string;
    source: 'ai' | 'user';
    payload: Record<string, unknown>;
  },
  actor: AuthUser
): Promise<ApprovalRequest> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('approval_requests')
    .insert({
      action_type: input.actionType,
      title: input.title,
      summary: input.summary,
      source: input.source,
      payload: input.payload,
      status: 'pending',
      requested_by: /^[0-9a-f-]{36}$/i.test(actor.id) ? actor.id : null,
      requested_by_name: actor.name,
    })
    .select()
    .single();
  if (error || !data) throw new Error(error?.message || 'Could not queue approval request');

  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'approval_requested',
    entityType: 'approval',
    entityId: String(data.id),
    details: `Queued ${input.actionType}: ${input.title}`,
  });

  return mapApproval(data as Record<string, unknown>);
}

export async function sbUpdateApprovalDecision(
  id: string,
  decision: {
    status: ApprovalStatus;
    reviewNote: string;
    executionResult: string;
  },
  adminUser: AuthUser
): Promise<ApprovalRequest | null> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('approval_requests')
    .update({
      status: decision.status,
      review_note: decision.reviewNote,
      execution_result: decision.executionResult,
      reviewed_by: /^[0-9a-f-]{36}$/i.test(adminUser.id) ? adminUser.id : null,
      reviewed_by_name: adminUser.name,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select()
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  await sbAppendAudit({
    actorId: adminUser.id,
    actorRole: adminUser.role,
    action: `approval_${decision.status}`,
    entityType: 'approval',
    entityId: id,
    details: `${decision.status.toUpperCase()}: ${String(data.title)} — ${decision.executionResult || decision.reviewNote}`,
  });

  return mapApproval(data as Record<string, unknown>);
}

// --- Business Settings ---
export async function sbGetSettings(): Promise<BusinessSettings> {
  const admin = getAdminClient();
  const { data, error } = await admin.from('business_settings').select('*').eq('id', 'default').maybeSingle();
  if (error || !data) return defaultBusinessSettings();
  return {
    businessName: String(data.business_name || 'GAVALTER Industrial Supplies'),
    tagline: String(data.tagline || ''),
    location: String(data.location || 'Kampala, Uganda'),
    contactEmail: String(data.contact_email || ''),
    contactPhone: String(data.contact_phone || ''),
    currency: String(data.currency || 'UGX'),
    quoteValidityDays: Math.max(1, Number(data.quote_validity_days) || 14),
    paymentInstructions: String(data.payment_instructions || ''),
    deliveryPolicy: String(data.delivery_policy || ''),
    updatedAt: String(data.updated_at || new Date().toISOString()),
  };
}

export async function sbUpdateSettings(
  patch: Partial<BusinessSettings>,
  actor: AuthUser
): Promise<BusinessSettings> {
  const admin = getAdminClient();
  const current = await sbGetSettings();
  const next: BusinessSettings = { ...current, ...patch, updatedAt: new Date().toISOString() };
  const { error } = await admin.from('business_settings').upsert({
    id: 'default',
    business_name: next.businessName,
    tagline: next.tagline,
    location: next.location,
    contact_email: next.contactEmail,
    contact_phone: next.contactPhone,
    currency: next.currency,
    quote_validity_days: next.quoteValidityDays,
    payment_instructions: next.paymentInstructions,
    delivery_policy: next.deliveryPolicy,
    updated_at: next.updatedAt,
  });
  if (error) throw new Error(error.message);

  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'settings_updated',
    entityType: 'settings',
    entityId: 'default',
    details: `Updated business settings (${next.businessName})`,
  });

  return next;
}

// --- Team & Audit Log ---
export async function sbListTeam(): Promise<TeamMember[]> {
  const admin = getAdminClient();
  const { data, error } = await admin.from('profiles').select('*').order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data || []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    name: String(r.full_name || ''),
    email: String(r.email || ''),
    role: (r.role as UserRole) || 'sales',
    createdAt: String(r.created_at || ''),
  }));
}

export async function sbCreateTeamMember(
  input: { name: string; email: string; password: string; role: UserRole },
  actor: AuthUser
): Promise<TeamMember> {
  const admin = getAdminClient();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.name },
  });
  if (createError || !created.user) {
    throw new Error(createError?.message || 'Could not create team member');
  }
  const { data: profile, error: profError } = await admin
    .from('profiles')
    .insert({
      id: created.user.id,
      full_name: input.name,
      email: input.email,
      role: input.role,
    })
    .select()
    .single();
  if (profError || !profile) throw new Error(profError?.message || 'Failed to save team profile');

  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'team_member_created',
    entityType: 'user',
    entityId: created.user.id,
    details: `Added ${input.role} member ${input.email}`,
  });

  return {
    id: String(profile.id),
    name: String(profile.full_name),
    email: String(profile.email),
    role: profile.role as UserRole,
    createdAt: String(profile.created_at),
  };
}

export async function sbUpdateTeamRole(id: string, role: UserRole, actor: AuthUser): Promise<TeamMember | null> {
  const admin = getAdminClient();
  const { data, error } = await admin.from('profiles').update({ role }).eq('id', id).select().maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  await sbAppendAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'team_role_changed',
    entityType: 'user',
    entityId: id,
    details: `Changed role for ${String(data.email)} to ${role}`,
  });
  return {
    id: String(data.id),
    name: String(data.full_name),
    email: String(data.email),
    role: data.role as UserRole,
    createdAt: String(data.created_at),
  };
}

export async function sbListAuditLog(limit = 150): Promise<AuditEntry[]> {
  const admin = getAdminClient();
  const [res, actorNames] = await Promise.all([
    admin.from('audit_log').select('*').order('created_at', { ascending: false }).limit(limit),
    getActorNames(admin),
  ]);
  if (res.error) throw new Error(res.error.message);
  return ((res.data || []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    actorId: String(row.actor_id || ''),
    actorName: row.actor_id ? actorNames.get(String(row.actor_id)) || 'Team Member' : 'System',
    actorRole: (row.actor_role as UserRole) || 'admin',
    action: String(row.action || ''),
    entityType: String(row.entity_type || ''),
    entityId: String(row.entity_id || ''),
    details: String(row.details || ''),
    createdAt: String(row.created_at || ''),
  }));
}
