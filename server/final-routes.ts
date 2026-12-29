import crypto from 'crypto';
import type { Express, Response } from 'express';
import {
  appendActivity,
  appendAudit,
  loadStore,
  normalizeEmail,
  saveStore,
} from './store.ts';
import {
  hashPassword,
  isAdminRole,
  isSuperAdminRole,
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  isSupabaseConfigured,
  sbAddLeadLog,
  sbDeleteLead,
  sbListLeads,
  sbListProducts,
  sbUpdateProduct,
} from './supabase.ts';
import {
  sbCreateApproval,
  sbCreateOrder,
  sbCreateProduct,
  sbCreateTeamMember,
  sbDeleteOrder,
  sbDeleteProduct,
  sbGetSettings,
  sbListApprovals,
  sbListAuditLog,
  sbListOrders,
  sbListTeam,
  sbUpdateApprovalDecision,
  sbUpdateOrder,
  sbUpdateSettings,
  sbUpdateTeamRole,
} from './supabase-ext.ts';
import { checkAiRateLimit } from './ai.ts';
import { prepareQuotationWithAi } from './ai-quotes.ts';
import type {
  AnalyticsSummary,
  ApprovalActionType,
  ApprovalRequest,
  DeliveryStatus,
  LeadStage,
  Order,
  OrderStatus,
  Product,
  SupplierVerificationStatus,
  UserRole,
} from '../src/types.ts';

const VALID_VERIFICATION: SupplierVerificationStatus[] = ['unverified', 'pending', 'verified'];
const VALID_ORDER_STATUS: OrderStatus[] = [
  'quote',
  'awaiting_payment',
  'paid',
  'dispatched',
  'delivered',
  'cancelled',
];
const VALID_DELIVERY_STATUS: DeliveryStatus[] = ['pending', 'packing', 'dispatched', 'delivered'];
const VALID_ACTION_TYPES: ApprovalActionType[] = [
  'send_whatsapp',
  'send_email',
  'update_product_price',
  'delete_lead',
  'confirm_order_payment',
  'create_quote',
];

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  quote: 'Quote',
  awaiting_payment: 'Awaiting Payment',
  paid: 'Paid',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  pending: 'Pending',
  packing: 'Packing',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
};

const STAGE_LABELS: Record<LeadStage, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  quoted: 'Quoted',
  won: 'Won',
  lost: 'Lost',
};

function txt(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function num(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.round(value);
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed);
  }
  return 0;
}

function makeOrderNumber(existingCount: number): string {
  const year = new Date().getFullYear();
  const seq = String(existingCount + 1).padStart(4, '0');
  const suffix = crypto.randomBytes(1).toString('hex').toUpperCase();
  return `GVL-${year}-${seq}${suffix}`;
}

export function registerFinalPhaseRoutes(app: Express): void {
  // --- PRODUCTS & SUPPLIERS ---
  app.get('/api/products', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const products = isSupabaseConfigured() ? await sbListProducts() : loadStore().products;
      res.json({ products });
    } catch {
      res.status(500).json({ error: 'Could not load products.' });
    }
  });

  app.post('/api/products', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const name = txt(req.body?.name, 140);
    const sku = txt(req.body?.sku, 60).toUpperCase();
    if (!name || !sku) {
      res.status(400).json({ error: 'Product name and SKU are required.' });
      return;
    }

    const rawVer = txt(req.body?.supplierVerification, 32).toLowerCase();
    const supplierVerification: SupplierVerificationStatus = (VALID_VERIFICATION as string[]).includes(rawVer)
      ? (rawVer as SupplierVerificationStatus)
      : 'unverified';

    const input = {
      name,
      category: txt(req.body?.category, 80) || 'Industrial Equipment',
      sku,
      isLeadProduct: Boolean(req.body?.isLeadProduct),
      unitPriceUgx: num(req.body?.unitPriceUgx),
      supplierCostUgx: num(req.body?.supplierCostUgx),
      deliveryCostUgx: num(req.body?.deliveryCostUgx),
      supplierName: txt(req.body?.supplierName, 120),
      supplierVerification,
      notes: txt(req.body?.notes, 1000),
    };

    if (isSupabaseConfigured() && req.user) {
      try {
        const product = await sbCreateProduct(input, req.user);
        res.status(201).json({ product });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not create product.';
        res.status(msg.toLowerCase().includes('duplicate') ? 409 : 500).json({ error: msg });
        return;
      }
    }

    const state = loadStore();
    if (state.products.some((p) => p.sku.toUpperCase() === sku)) {
      res.status(409).json({ error: `SKU ${sku} already exists.` });
      return;
    }
    const product: Product = {
      id: crypto.randomUUID(),
      ...input,
      updatedAt: new Date().toISOString(),
    };
    state.products.push(product);
    appendActivity(state, {
      actorName: req.user?.name || 'Admin',
      action: 'added product',
      target: product.name,
      category: 'product',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'product_created',
      entityType: 'product',
      entityId: product.id,
      details: `Added ${product.name} (${product.sku})`,
    });
    saveStore(state);
    res.status(201).json({ product });
  });

  app.delete('/api/products/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.id, 80);
    if (isSupabaseConfigured() && req.user) {
      try {
        const ok = await sbDeleteProduct(id, req.user);
        if (!ok) {
          res.status(404).json({ error: 'Product not found.' });
          return;
        }
        res.json({ ok: true });
        return;
      } catch {
        res.status(500).json({ error: 'Could not delete product.' });
        return;
      }
    }

    const state = loadStore();
    const idx = state.products.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const [removed] = state.products.splice(idx, 1);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'product_deleted',
      entityType: 'product',
      entityId: id,
      details: `Deleted ${removed!.name}`,
    });
    saveStore(state);
    res.json({ ok: true });
  });

  // --- QUOTATIONS, ORDERS, PAYMENTS & LOGISTICS ---
  app.get('/api/orders', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const orders = isSupabaseConfigured() ? await sbListOrders() : loadStore().orders;
      res.json({ orders });
    } catch {
      res.status(500).json({ error: 'Could not load orders.' });
    }
  });

  app.post('/api/orders', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const customerName = txt(req.body?.customerName, 140);
    const productName = txt(req.body?.productName, 140);
    if (!customerName || !productName) {
      res.status(400).json({ error: 'Customer name and product are required.' });
      return;
    }

    const rawStatus = txt(req.body?.status, 32).toLowerCase();
    let status: OrderStatus = (VALID_ORDER_STATUS as string[]).includes(rawStatus)
      ? (rawStatus as OrderStatus)
      : 'quote';

    // Security: staff cannot self-confirm paid/dispatched/delivered orders
    if (!isAdminRole(req.user?.role) && (status === 'paid' || status === 'dispatched' || status === 'delivered')) {
      res.status(403).json({
        error: 'Confirming payments or fulfillment requires Admin approval. Submit as a Quote or Awaiting Payment and queue for approval.',
      });
      return;
    }

    const rawDelivery = txt(req.body?.deliveryStatus, 32).toLowerCase();
    const deliveryStatus: DeliveryStatus = (VALID_DELIVERY_STATUS as string[]).includes(rawDelivery)
      ? (rawDelivery as DeliveryStatus)
      : 'pending';

    const quantity = Math.max(1, Math.min(1000, num(req.body?.quantity) || 1));
    const unitPriceUgx = num(req.body?.unitPriceUgx);
    const deliveryFeeUgx = num(req.body?.deliveryFeeUgx);
    const amountPaidUgx = isAdminRole(req.user?.role) ? num(req.body?.amountPaidUgx) : 0;

    const existingCount = isSupabaseConfigured() ? (await sbListOrders()).length : loadStore().orders.length;
    const orderNumber = makeOrderNumber(existingCount);

    const payload = {
      orderNumber,
      leadId: txt(req.body?.leadId, 80) || null,
      customerName,
      customerPhone: txt(req.body?.customerPhone, 40),
      customerEmail: txt(req.body?.customerEmail, 120),
      productId: txt(req.body?.productId, 80) || null,
      productName,
      quantity,
      unitPriceUgx,
      deliveryFeeUgx,
      amountPaidUgx,
      paymentMethod: txt(req.body?.paymentMethod, 60),
      paymentReference: txt(req.body?.paymentReference, 100),
      deliveryAddress: txt(req.body?.deliveryAddress, 240),
      deliveryStatus,
      status,
      notes: txt(req.body?.notes, 1000),
    };

    if (isSupabaseConfigured() && req.user) {
      try {
        const order = await sbCreateOrder(payload, req.user);
        res.status(201).json({ order });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Could not create order.' });
        return;
      }
    }

    const state = loadStore();
    const now = new Date().toISOString();
    const order: Order = {
      id: crypto.randomUUID(),
      ...payload,
      approvedBy: status === 'paid' && isAdminRole(req.user?.role) ? req.user!.name : null,
      approvedAt: status === 'paid' && isAdminRole(req.user?.role) ? now : null,
      createdBy: req.user?.name || 'User',
      createdAt: now,
      updatedAt: now,
    };
    state.orders.unshift(order);
    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: `created ${status === 'quote' ? 'quotation' : 'order'}`,
      target: `${order.orderNumber} · ${order.customerName}`,
      category: 'system',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'order_created',
      entityType: 'order',
      entityId: order.id,
      details: `Created ${status} ${order.orderNumber} for ${order.customerName} (UGX ${(order.quantity * order.unitPriceUgx + order.deliveryFeeUgx).toLocaleString()})`,
    });
    saveStore(state);
    res.status(201).json({ order });
  });

  app.patch('/api/orders/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.id, 80);
    const wantsFinancialChange =
      req.body?.status === 'paid' ||
      req.body?.status === 'dispatched' ||
      req.body?.status === 'delivered' ||
      req.body?.amountPaidUgx !== undefined ||
      req.body?.deliveryFeeUgx !== undefined;

    if (wantsFinancialChange && !isAdminRole(req.user?.role)) {
      res.status(403).json({
        error: 'Only an Admin can confirm payments, adjust fees, or mark orders dispatched/delivered. Submit a payment confirmation request in the Approval Queue.',
      });
      return;
    }

    const patch: Partial<{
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
    }> = {};

    if (req.body?.status !== undefined) {
      const s = txt(req.body.status, 32).toLowerCase();
      if ((VALID_ORDER_STATUS as string[]).includes(s)) patch.status = s as OrderStatus;
    }
    if (req.body?.deliveryStatus !== undefined) {
      const d = txt(req.body.deliveryStatus, 32).toLowerCase();
      if ((VALID_DELIVERY_STATUS as string[]).includes(d)) patch.deliveryStatus = d as DeliveryStatus;
    }
    if (req.body?.amountPaidUgx !== undefined) patch.amountPaidUgx = num(req.body.amountPaidUgx);
    if (req.body?.paymentMethod !== undefined) patch.paymentMethod = txt(req.body.paymentMethod, 60);
    if (req.body?.paymentReference !== undefined) patch.paymentReference = txt(req.body.paymentReference, 100);
    if (req.body?.deliveryAddress !== undefined) patch.deliveryAddress = txt(req.body.deliveryAddress, 240);
    if (req.body?.deliveryFeeUgx !== undefined) patch.deliveryFeeUgx = num(req.body.deliveryFeeUgx);
    if (req.body?.notes !== undefined) patch.notes = txt(req.body.notes, 1000);
    if (patch.status === 'paid' && isAdminRole(req.user?.role)) {
      patch.approvedById = req.user!.id;
      patch.approvedAt = new Date().toISOString();
    }

    if (isSupabaseConfigured() && req.user) {
      try {
        const order = await sbUpdateOrder(id, patch, req.user);
        if (!order) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }
        res.json({ order });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Could not update order.' });
        return;
      }
    }

    const state = loadStore();
    const order = state.orders.find((o) => o.id === id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (patch.status !== undefined) order.status = patch.status;
    if (patch.deliveryStatus !== undefined) order.deliveryStatus = patch.deliveryStatus;
    if (patch.amountPaidUgx !== undefined) order.amountPaidUgx = patch.amountPaidUgx;
    if (patch.paymentMethod !== undefined) order.paymentMethod = patch.paymentMethod;
    if (patch.paymentReference !== undefined) order.paymentReference = patch.paymentReference;
    if (patch.deliveryAddress !== undefined) order.deliveryAddress = patch.deliveryAddress;
    if (patch.deliveryFeeUgx !== undefined) order.deliveryFeeUgx = patch.deliveryFeeUgx;
    if (patch.notes !== undefined) order.notes = patch.notes;
    if (patch.status === 'paid' && isAdminRole(req.user?.role)) {
      order.approvedBy = req.user!.name;
      order.approvedAt = new Date().toISOString();
    }
    order.updatedAt = new Date().toISOString();

    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: `updated order to ${ORDER_STATUS_LABELS[order.status]}`,
      target: order.orderNumber,
      category: 'system',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'order_updated',
      entityType: 'order',
      entityId: order.id,
      details: `Updated ${order.orderNumber} (status=${order.status}, delivery=${order.deliveryStatus}, paid=UGX ${order.amountPaidUgx.toLocaleString()})`,
    });
    saveStore(state);
    res.json({ order });
  });

  app.delete('/api/orders/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.id, 80);
    if (isSupabaseConfigured() && req.user) {
      try {
        const ok = await sbDeleteOrder(id, req.user);
        if (!ok) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }
        res.json({ ok: true });
        return;
      } catch {
        res.status(500).json({ error: 'Could not delete order.' });
        return;
      }
    }
    const state = loadStore();
    const idx = state.orders.findIndex((o) => o.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const [removed] = state.orders.splice(idx, 1);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'order_deleted',
      entityType: 'order',
      entityId: id,
      details: `Deleted order ${removed!.orderNumber}`,
    });
    saveStore(state);
    res.json({ ok: true });
  });

  // --- APPROVAL QUEUE (Human-in-the-loop AI Actions) ---
  app.get('/api/approvals', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const approvals = isSupabaseConfigured() ? await sbListApprovals() : loadStore().approvals;
      res.json({ approvals });
    } catch {
      res.status(500).json({ error: 'Could not load approval queue.' });
    }
  });

  app.post('/api/approvals', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const rawAction = txt(req.body?.actionType, 48).toLowerCase();
    if (!(VALID_ACTION_TYPES as string[]).includes(rawAction)) {
      res.status(400).json({ error: 'Invalid approval action type.' });
      return;
    }
    const title = txt(req.body?.title, 160);
    if (!title) {
      res.status(400).json({ error: 'Approval title is required.' });
      return;
    }
    const summary = txt(req.body?.summary, 1000);
    const source: 'ai' | 'user' = req.body?.source === 'ai' ? 'ai' : 'user';
    const payload =
      req.body?.payload && typeof req.body.payload === 'object' && !Array.isArray(req.body.payload)
        ? (req.body.payload as Record<string, unknown>)
        : {};

    if (isSupabaseConfigured() && req.user) {
      try {
        const approval = await sbCreateApproval(
          { actionType: rawAction as ApprovalActionType, title, summary, source, payload },
          req.user
        );
        res.status(201).json({ approval });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Could not queue approval.' });
        return;
      }
    }

    const state = loadStore();
    const approval: ApprovalRequest = {
      id: crypto.randomUUID(),
      actionType: rawAction as ApprovalActionType,
      title,
      summary,
      source,
      payload,
      status: 'pending',
      requestedById: req.user?.id || 'unknown',
      requestedByName: req.user?.name || 'User',
      reviewedById: null,
      reviewedByName: null,
      reviewNote: '',
      executionResult: '',
      createdAt: new Date().toISOString(),
      reviewedAt: null,
    };
    state.approvals.unshift(approval);
    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: 'queued approval request',
      target: title,
      category: 'system',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'approval_requested',
      entityType: 'approval',
      entityId: approval.id,
      details: `Queued ${approval.actionType}: ${title}`,
    });
    saveStore(state);
    res.status(201).json({ approval });
  });

  app.post('/api/approvals/:id/decision', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.id, 80);
    const decision = txt(req.body?.decision, 16).toLowerCase();
    const reviewNote = txt(req.body?.reviewNote, 500);
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be "approve" or "reject".' });
      return;
    }

    const actor = req.user!;
    const useSb = isSupabaseConfigured();
    const approvals = useSb ? await sbListApprovals() : loadStore().approvals;
    const item = approvals.find((a) => a.id === id);
    if (!item) {
      res.status(404).json({ error: 'Approval request not found.' });
      return;
    }
    if (item.status !== 'pending') {
      res.status(409).json({ error: `This request has already been ${item.status}.` });
      return;
    }

    if (decision === 'reject') {
      if (useSb) {
        const updated = await sbUpdateApprovalDecision(id, { status: 'rejected', reviewNote, executionResult: 'Rejected by Admin.' }, actor);
        res.json({ approval: updated });
        return;
      }
      const state = loadStore();
      const target = state.approvals.find((a) => a.id === id)!;
      target.status = 'rejected';
      target.reviewedById = actor.id;
      target.reviewedByName = actor.name;
      target.reviewNote = reviewNote;
      target.executionResult = 'Rejected by Admin.';
      target.reviewedAt = new Date().toISOString();
      appendAudit(state, {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'approval_rejected',
        entityType: 'approval',
        entityId: id,
        details: `Rejected ${target.actionType}: ${target.title}`,
      });
      saveStore(state);
      res.json({ approval: target });
      return;
    }

    // Execute approved action safely
    let executionResult = 'Approved and logged in audit trail.';
    try {
      const p = item.payload || {};

      if (item.actionType === 'update_product_price') {
        const productId = txt(p.productId, 80);
        const patch = {
          unitPriceUgx: p.unitPriceUgx !== undefined ? num(p.unitPriceUgx) : undefined,
          supplierCostUgx: p.supplierCostUgx !== undefined ? num(p.supplierCostUgx) : undefined,
          deliveryCostUgx: p.deliveryCostUgx !== undefined ? num(p.deliveryCostUgx) : undefined,
        };
        if (useSb) {
          const updated = await sbUpdateProduct(productId, patch, actor);
          executionResult = updated ? `Updated pricing for ${updated.name}.` : 'Product not found; no change made.';
        } else {
          const state = loadStore();
          const prod = state.products.find((x) => x.id === productId);
          if (prod) {
            if (patch.unitPriceUgx !== undefined) prod.unitPriceUgx = patch.unitPriceUgx;
            if (patch.supplierCostUgx !== undefined) prod.supplierCostUgx = patch.supplierCostUgx;
            if (patch.deliveryCostUgx !== undefined) prod.deliveryCostUgx = patch.deliveryCostUgx;
            prod.updatedAt = new Date().toISOString();
            executionResult = `Updated pricing for ${prod.name} (UGX ${prod.unitPriceUgx.toLocaleString()}).`;
          }
        }
      } else if (item.actionType === 'delete_lead') {
        const leadId = txt(p.leadId, 80);
        if (useSb) {
          const ok = await sbDeleteLead(leadId, actor);
          executionResult = ok ? 'Lead permanently deleted after admin approval.' : 'Lead was already removed.';
        } else {
          const state = loadStore();
          const idx = state.leads.findIndex((l) => l.id === leadId);
          if (idx !== -1) {
            const [rem] = state.leads.splice(idx, 1);
            executionResult = `Deleted lead ${rem!.companyName}.`;
          } else {
            executionResult = 'Lead was already removed.';
          }
        }
      } else if (item.actionType === 'confirm_order_payment') {
        const orderId = txt(p.orderId, 80);
        const amountPaidUgx = num(p.amountPaidUgx);
        const paymentReference = txt(p.paymentReference, 100);
        const paymentMethod = txt(p.paymentMethod, 60);
        if (useSb) {
          const updated = await sbUpdateOrder(
            orderId,
            {
              status: 'paid',
              amountPaidUgx,
              paymentReference,
              paymentMethod,
              approvedById: actor.id,
              approvedAt: new Date().toISOString(),
            },
            actor
          );
          executionResult = updated ? `Confirmed payment for ${updated.orderNumber}.` : 'Order not found.';
        } else {
          const state = loadStore();
          const ord = state.orders.find((o) => o.id === orderId);
          if (ord) {
            ord.status = 'paid';
            if (amountPaidUgx > 0) ord.amountPaidUgx = amountPaidUgx;
            if (paymentReference) ord.paymentReference = paymentReference;
            if (paymentMethod) ord.paymentMethod = paymentMethod;
            ord.approvedBy = actor.name;
            ord.approvedAt = new Date().toISOString();
            ord.updatedAt = new Date().toISOString();
            executionResult = `Confirmed payment for ${ord.orderNumber} (UGX ${ord.amountPaidUgx.toLocaleString()}).`;
          }
        }
      } else if (item.actionType === 'create_quote') {
        const existingCount = useSb ? (await sbListOrders()).length : loadStore().orders.length;
        const orderNumber = makeOrderNumber(existingCount);
        const newOrderInput = {
          orderNumber,
          leadId: txt(p.leadId, 80) || null,
          customerName: txt(p.customerName, 140) || 'Prospective Customer',
          customerPhone: txt(p.customerPhone, 40),
          customerEmail: txt(p.customerEmail, 120),
          productId: txt(p.productId, 80) || null,
          productName: txt(p.productName, 140) || 'Handheld Inkjet Batch Printer',
          quantity: Math.max(1, num(p.quantity) || 1),
          unitPriceUgx: num(p.unitPriceUgx),
          deliveryFeeUgx: num(p.deliveryFeeUgx),
          amountPaidUgx: 0,
          paymentMethod: '',
          paymentReference: '',
          deliveryAddress: txt(p.deliveryAddress, 240),
          deliveryStatus: 'pending' as DeliveryStatus,
          status: 'quote' as OrderStatus,
          notes: txt(p.notes, 1000),
        };
        if (useSb) {
          const created = await sbCreateOrder(newOrderInput, actor);
          executionResult = `Created approved quotation ${created.orderNumber} for ${created.customerName}.`;
        } else {
          const state = loadStore();
          const now = new Date().toISOString();
          state.orders.unshift({
            id: crypto.randomUUID(),
            ...newOrderInput,
            approvedBy: actor.name,
            approvedAt: now,
            createdBy: item.requestedByName,
            createdAt: now,
            updatedAt: now,
          });
          executionResult = `Created approved quotation ${orderNumber} for ${newOrderInput.customerName}.`;
        }
      } else if (item.actionType === 'send_whatsapp' || item.actionType === 'send_email') {
        const leadId = txt(p.leadId, 80);
        const recipient = txt(p.recipient, 140) || 'prospect';
        const messageBody = txt(p.message, 800);
        const channelLabel = item.actionType === 'send_whatsapp' ? 'WhatsApp' : 'Email';
        if (leadId) {
          if (useSb) {
            await sbAddLeadLog(
              leadId,
              {
                type: item.actionType === 'send_email' ? 'email' : 'note',
                summary: `[Approved ${channelLabel} draft for ${recipient}] ${messageBody.slice(0, 260)}`,
                dueDate: null,
              },
              actor
            );
          } else {
            const state = loadStore();
            const lead = state.leads.find((l) => l.id === leadId);
            if (lead) {
              lead.logs.unshift({
                id: crypto.randomUUID(),
                type: item.actionType === 'send_email' ? 'email' : 'note',
                summary: `[Approved ${channelLabel} draft for ${recipient}] ${messageBody.slice(0, 260)}`,
                dueDate: null,
                completed: true,
                createdBy: actor.name,
                createdAt: new Date().toISOString(),
              });
              lead.updatedAt = new Date().toISOString();
            }
          }
        }
        executionResult = `${channelLabel} message approved and logged. No external provider is connected yet — copy & dispatch manually.`;
      }
    } catch (err) {
      executionResult = `Approval recorded, but execution failed: ${err instanceof Error ? err.message : 'Unknown error'}`;
    }

    if (useSb) {
      const updated = await sbUpdateApprovalDecision(
        id,
        { status: 'executed', reviewNote, executionResult },
        actor
      );
      res.json({ approval: updated });
      return;
    }

    const state = loadStore();
    const target = state.approvals.find((a) => a.id === id)!;
    target.status = 'executed';
    target.reviewedById = actor.id;
    target.reviewedByName = actor.name;
    target.reviewNote = reviewNote;
    target.executionResult = executionResult;
    target.reviewedAt = new Date().toISOString();
    appendActivity(state, {
      actorName: actor.name,
      action: 'approved & executed',
      target: target.title,
      category: 'system',
    });
    appendAudit(state, {
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'approval_executed',
      entityType: 'approval',
      entityId: id,
      details: `Executed ${target.actionType}: ${target.title} — ${executionResult}`,
    });
    saveStore(state);
    res.json({ approval: target });
  });

  // --- ANALYTICS & REPORTS ---
  app.get('/api/analytics', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [leads, products, orders, approvals] = isSupabaseConfigured()
        ? await Promise.all([sbListLeads(), sbListProducts(), sbListOrders(), sbListApprovals()])
        : (() => {
            const s = loadStore();
            return [s.leads, s.products, s.orders, s.approvals];
          })();

      const activeLeads = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
      const wonLeads = leads.filter((l) => l.stage === 'won');
      const lostLeads = leads.filter((l) => l.stage === 'lost');
      const closedCount = wonLeads.length + lostLeads.length;
      const conversionRatePct = closedCount > 0 ? Math.round((wonLeads.length / closedCount) * 1000) / 10 : 0;

      const confirmedOrders = orders.filter(
        (o) => o.status === 'paid' || o.status === 'dispatched' || o.status === 'delivered'
      );
      const confirmedRevenueUgx = confirmedOrders.reduce(
        (sum, o) => sum + o.quantity * o.unitPriceUgx + (o.deliveryFeeUgx || 0),
        0
      );
      const totalCollectedUgx = orders
        .filter((o) => o.status !== 'cancelled')
        .reduce((sum, o) => sum + (o.amountPaidUgx || 0), 0);
      const activeOrdersTotal = orders
        .filter((o) => o.status !== 'cancelled' && o.status !== 'quote')
        .reduce((sum, o) => sum + o.quantity * o.unitPriceUgx + (o.deliveryFeeUgx || 0), 0);

      const stages: LeadStage[] = ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost'];
      const stageCounts = stages.map((stage) => {
        const list = leads.filter((l) => l.stage === stage);
        return {
          stage,
          label: STAGE_LABELS[stage],
          count: list.length,
          valueUgx: list.reduce((sum, l) => sum + (l.estimatedValueUgx || 0), 0),
        };
      });

      const sourceMap = new Map<string, { count: number; valueUgx: number }>();
      for (const l of leads) {
        const key = l.source || 'Manual entry';
        const cur = sourceMap.get(key) || { count: 0, valueUgx: 0 };
        cur.count += 1;
        cur.valueUgx += l.estimatedValueUgx || 0;
        sourceMap.set(key, cur);
      }

      const orderStatusBreakdown = VALID_ORDER_STATUS.map((status) => {
        const list = orders.filter((o) => o.status === status);
        return {
          status,
          label: ORDER_STATUS_LABELS[status],
          count: list.length,
          totalUgx: list.reduce((sum, o) => sum + o.quantity * o.unitPriceUgx + (o.deliveryFeeUgx || 0), 0),
        };
      });

      const deliveryStatusBreakdown = VALID_DELIVERY_STATUS.map((status) => ({
        status,
        label: DELIVERY_STATUS_LABELS[status],
        count: orders.filter((o) => o.status !== 'cancelled' && o.deliveryStatus === status).length,
      }));

      const summary: AnalyticsSummary = {
        totalLeads: leads.length,
        activeLeads: activeLeads.length,
        wonLeads: wonLeads.length,
        lostLeads: lostLeads.length,
        conversionRatePct,
        pipelineValueUgx: activeLeads.reduce((sum, l) => sum + (l.estimatedValueUgx || 0), 0),
        quotedValueUgx: leads
          .filter((l) => l.stage === 'quoted')
          .reduce((sum, l) => sum + (l.estimatedValueUgx || 0), 0),
        confirmedOrdersCount: confirmedOrders.length,
        confirmedRevenueUgx,
        totalCollectedUgx,
        outstandingBalanceUgx: Math.max(0, activeOrdersTotal - totalCollectedUgx),
        stageCounts,
        sourceBreakdown: Array.from(sourceMap.entries())
          .map(([source, v]) => ({ source, ...v }))
          .sort((a, b) => b.count - a.count),
        orderStatusBreakdown,
        deliveryStatusBreakdown,
        productReadiness: {
          totalProducts: products.length,
          pricedProducts: products.filter((p) => p.unitPriceUgx > 0 && p.supplierCostUgx > 0).length,
          verifiedSuppliers: products.filter((p) => p.supplierVerification === 'verified').length,
        },
        pendingApprovalsCount: approvals.filter((a) => a.status === 'pending').length,
      };
      res.json(summary);
    } catch {
      res.status(500).json({ error: 'Could not compute analytics.' });
    }
  });

  // --- TEAM, ROLES & SALES AGENTS ---
  app.get('/api/team', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (isSupabaseConfigured()) {
        const all = await sbListTeam();
        const visible = isAdminRole(req.user?.role) ? all : all.filter((m) => m.id === req.user?.id);
        res.json({ members: visible });
        return;
      }
      const state = loadStore();
      const mapped = state.users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.createdAt,
      }));
      if (req.user?.id === 'env-admin' && !mapped.some((u) => u.email === req.user!.email)) {
        mapped.unshift({
          id: req.user.id,
          name: req.user.name,
          email: req.user.email,
          role: req.user.role,
          createdAt: req.user.createdAt || new Date().toISOString(),
        });
      }
      res.json({
        members: isAdminRole(req.user?.role) ? mapped : mapped.filter((m) => m.id === req.user?.id),
      });
    } catch {
      res.status(500).json({ error: 'Could not load team members.' });
    }
  });

  app.post('/api/team', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const name = txt(req.body?.name, 80);
    const email = normalizeEmail(txt(req.body?.email, 120));
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const requestedRole: UserRole =
      req.body?.role === 'super_admin' ? 'super_admin' : req.body?.role === 'admin' ? 'admin' : 'sales';
    if (requestedRole === 'super_admin' && !isSuperAdminRole(req.user?.role)) {
      res.status(403).json({ error: 'Only a Super Admin can create another Super Admin account.' });
      return;
    }
    const role: UserRole = requestedRole;

    if (name.length < 2 || !email.includes('@') || password.length < 8) {
      res.status(400).json({ error: 'Provide full name, valid email, and password (min 8 characters).' });
      return;
    }

    if (isSupabaseConfigured() && req.user) {
      try {
        const member = await sbCreateTeamMember({ name, email, password, role }, req.user);
        res.status(201).json({ member });
        return;
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create team member.' });
        return;
      }
    }

    const state = loadStore();
    if (state.users.some((u) => normalizeEmail(u.email) === email)) {
      res.status(409).json({ error: 'A team member with this email already exists.' });
      return;
    }
    const { hash, salt } = hashPassword(password);
    const user = {
      id: crypto.randomUUID(),
      name,
      email,
      role,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: new Date().toISOString(),
    };
    state.users.push(user);
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'admin',
      action: 'team_member_created',
      entityType: 'user',
      entityId: user.id,
      details: `Added ${role} member ${email}`,
    });
    saveStore(state);
    res.status(201).json({
      member: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt },
    });
  });

  app.patch('/api/team/:id/role', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const id = txt(req.params.id, 80);
    const role: UserRole =
      req.body?.role === 'super_admin' ? 'super_admin' : req.body?.role === 'admin' ? 'admin' : 'sales';
    if (role === 'super_admin' && !isSuperAdminRole(req.user?.role)) {
      res.status(403).json({ error: 'Only a Super Admin can promote an account to Super Admin.' });
      return;
    }
    if (id === req.user?.id && !isAdminRole(role)) {
      res.status(400).json({ error: 'You cannot demote your own active Admin session.' });
      return;
    }
    if (isSupabaseConfigured() && req.user) {
      const updated = await sbUpdateTeamRole(id, role, req.user);
      if (!updated) {
        res.status(404).json({ error: 'Team member not found.' });
        return;
      }
      res.json({ member: updated });
      return;
    }
    const state = loadStore();
    const user = state.users.find((u) => u.id === id);
    if (!user) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }
    user.role = role;
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: 'admin',
      action: 'team_role_changed',
      entityType: 'user',
      entityId: id,
      details: `Changed role for ${user.email} to ${role}`,
    });
    saveStore(state);
    res.json({ member: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt } });
  });

  // --- AUDIT LOG ---
  app.get('/api/audit', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const entries = isSupabaseConfigured() ? await sbListAuditLog(150) : loadStore().auditLog.slice(0, 150);
      res.json({ entries });
    } catch {
      res.status(500).json({ error: 'Could not load audit log.' });
    }
  });

  // --- BUSINESS SETTINGS ---
  app.get('/api/settings', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const settings = isSupabaseConfigured() ? await sbGetSettings() : loadStore().settings;
      res.json({ settings });
    } catch {
      res.status(500).json({ error: 'Could not load settings.' });
    }
  });

  app.patch('/api/settings', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const patch = {
      businessName: req.body?.businessName !== undefined ? txt(req.body.businessName, 140) : undefined,
      tagline: req.body?.tagline !== undefined ? txt(req.body.tagline, 200) : undefined,
      location: req.body?.location !== undefined ? txt(req.body.location, 140) : undefined,
      contactEmail: req.body?.contactEmail !== undefined ? txt(req.body.contactEmail, 120) : undefined,
      contactPhone: req.body?.contactPhone !== undefined ? txt(req.body.contactPhone, 40) : undefined,
      quoteValidityDays:
        req.body?.quoteValidityDays !== undefined
          ? Math.max(1, Math.min(365, num(req.body.quoteValidityDays) || 14))
          : undefined,
      paymentInstructions:
        req.body?.paymentInstructions !== undefined ? txt(req.body.paymentInstructions, 1000) : undefined,
      deliveryPolicy: req.body?.deliveryPolicy !== undefined ? txt(req.body.deliveryPolicy, 1000) : undefined,
    };
    const cleaned = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));

    if (isSupabaseConfigured() && req.user) {
      try {
        const settings = await sbUpdateSettings(cleaned, req.user);
        res.json({ settings });
        return;
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Could not update settings.' });
        return;
      }
    }

    const state = loadStore();
    state.settings = { ...state.settings, ...cleaned, updatedAt: new Date().toISOString() };
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'Admin',
      actorRole: 'admin',
      action: 'settings_updated',
      entityType: 'settings',
      entityId: 'default',
      details: `Updated business settings (${state.settings.businessName})`,
    });
    saveStore(state);
    res.json({ settings: state.settings });
  });

  // --- AI QUOTATION PREPARATION ---
  app.post('/api/ai/prepare-quote', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rate = checkAiRateLimit(req.user.id);
    if (!rate.allowed) {
      res.status(429).json({ error: rate.reason || 'Rate limit exceeded.' });
      return;
    }
    try {
      const result = await prepareQuotationWithAi({
        customerName: txt(req.body?.customerName, 140),
        productId: txt(req.body?.productId, 80) || undefined,
        leadId: txt(req.body?.leadId, 80) || undefined,
        quantity: num(req.body?.quantity) || 1,
        deliveryFeeUgx: req.body?.deliveryFeeUgx !== undefined ? num(req.body.deliveryFeeUgx) : undefined,
        notes: txt(req.body?.notes, 500) || undefined,
        user: req.user,
      });
      res.json(result);
    } catch (err) {
      const rawStatus =
        err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      res.status(rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500).json({
        error: err instanceof Error ? err.message : 'Unable to prepare quotation right now.',
      });
    }
  });
}
