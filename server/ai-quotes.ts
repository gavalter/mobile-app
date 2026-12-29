import { GoogleGenAI } from '@google/genai';
import type { AuthUser, PreparedQuoteResult } from '../src/types.ts';
import { AI_MODEL, isGeminiConfigured } from './ai.ts';
import { loadStore } from './store.ts';
import { isSupabaseConfigured, sbListLeads, sbListProducts } from './supabase.ts';
import { sbGetSettings } from './supabase-ext.ts';

const QUOTE_SCHEMA = {
  type: 'object',
  properties: {
    coverMessage: { type: 'string' },
    terms: { type: 'array', items: { type: 'string' } },
    assumptions: { type: 'array', items: { type: 'string' } },
  },
  required: ['coverMessage', 'terms', 'assumptions'],
};

export async function prepareQuotationWithAi(params: {
  customerName: string;
  productId?: string;
  leadId?: string;
  quantity: number;
  deliveryFeeUgx?: number;
  notes?: string;
  user: AuthUser;
}): Promise<PreparedQuoteResult> {
  const started = Date.now();
  if (!isGeminiConfigured()) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  const [products, leads, settings] = isSupabaseConfigured()
    ? await Promise.all([sbListProducts(), sbListLeads(), sbGetSettings()])
    : (() => {
        const s = loadStore();
        return [s.products, s.leads, s.settings];
      })();

  const product =
    (params.productId && products.find((p) => p.id === params.productId)) ||
    products.find((p) => p.isLeadProduct) ||
    products[0];

  const lead = params.leadId ? leads.find((l) => l.id === params.leadId) : undefined;
  const customerName = (params.customerName || lead?.companyName || lead?.contactName || 'Prospective Customer').trim();
  const productName = product?.name || 'Handheld Inkjet Batch Printer';
  const quantity = Math.max(1, Math.min(500, Math.round(params.quantity || 1)));
  const unitPriceUgx = product?.unitPriceUgx || 0;
  const deliveryFeeUgx = Math.max(0, Math.round(params.deliveryFeeUgx ?? (product?.deliveryCostUgx || 0)));
  const subtotalUgx = quantity * unitPriceUgx;
  const totalUgx = subtotalUgx + deliveryFeeUgx;
  const pricingMissing = unitPriceUgx <= 0;
  const validityDays = settings.quoteValidityDays || 14;

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const facts = {
    businessName: settings.businessName,
    location: settings.location,
    customerName,
    leadIndustry: lead?.industry || 'Not specified',
    productName,
    sku: product?.sku || 'Not set',
    quantity,
    unitPriceUgx,
    deliveryFeeUgx,
    subtotalUgx,
    totalUgx,
    validityDays,
    supplierVerification: product?.supplierVerification || 'unverified',
    paymentInstructionsSet: Boolean(settings.paymentInstructions),
    extraNotes: (params.notes || '').slice(0, 400),
  };

  const interaction = await ai.interactions.create({
    model: AI_MODEL,
    input: `Prepare a concise, professional B2B quotation cover message, clear payment/delivery terms, and explicit assumptions for GAVALTER Industrial Supplies using ONLY these verified server-calculated facts:\n${JSON.stringify(facts)}\nRules:\n- NEVER invent unit prices, discounts, bank account numbers, warranty periods, or delivery dates.\n- If unitPriceUgx is 0, clearly flag in assumptions that selling price must be entered and approved before sending.\n- If supplierVerification is not "verified", note in assumptions that lead time depends on supplier confirmation.\n- Return clean JSON matching the schema.`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: QUOTE_SCHEMA,
    },
  });

  const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
    coverMessage?: string;
    terms?: string[];
    assumptions?: string[];
  };

  const defaultAssumptions: string[] = [];
  if (pricingMissing) {
    defaultAssumptions.push('Unit selling price is UGX 0 (not yet configured). Enter real pricing before sending.');
  }
  if (!product || product.supplierVerification !== 'verified') {
    defaultAssumptions.push('Supplier verification is pending/unverified; confirm stock and lead time before commitment.');
  }

  return {
    customerName,
    productName,
    quantity,
    unitPriceUgx,
    deliveryFeeUgx,
    subtotalUgx,
    totalUgx,
    validityDays,
    coverMessage:
      parsed.coverMessage?.trim() ||
      `Dear ${customerName}, please find our draft quotation for ${quantity} x ${productName}.`,
    terms: Array.isArray(parsed.terms) ? parsed.terms.filter((t) => typeof t === 'string').slice(0, 6) : [],
    assumptions: Array.from(
      new Set([
        ...defaultAssumptions,
        ...(Array.isArray(parsed.assumptions) ? parsed.assumptions.filter((a) => typeof a === 'string') : []),
      ])
    ).slice(0, 6),
    pricingMissing,
    meta: {
      model: AI_MODEL,
      storageMode: isSupabaseConfigured() ? 'supabase_rls' : 'local_workspace',
      userRole: params.user.role,
      latencyMs: Date.now() - started,
      generatedAt: new Date().toISOString(),
    },
  };
}
