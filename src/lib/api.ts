import type {
  AiChatRequest,
  AiConnectionTestReport,
  AiStructuredResponse,
  AnalyticsSummary,
  ApprovalActionType,
  ApprovalRequest,
  AuditEntry,
  AuthUser,
  BusinessSettings,
  CsvImportLeadInput,
  Customer,
  DeliveryStatus,
  DuplicatePreviewResult,
  Expense,
  ExpenseCategory,
  FinancePnlSummary,
  GoogleSheetsConfig,
  GoogleSheetsTabName,
  IntelligenceCapability,
  IntelligenceResponse,
  Lead,
  LogType,
  MfaStatus,
  Order,
  OrderStatus,
  OverviewSummary,
  PreparedQuoteResult,
  Product,
  Supplier,
  SupplierQuote,
  SupplierQuoteStatus,
  SupplierVerificationStatus,
  TeamMember,
  TraceabilityReport,
  UserRole,
  WarrantyClaim,
  WarrantyStatus,
  WarrantyType,
} from '../types';

export interface AuthStatusResponse {
  needsSetup: boolean;
  hasEnvAdmin: boolean;
  adminEmailHint?: string;
}

export interface AuthSuccessResponse {
  token?: string;
  user: AuthUser;
  mfaRequired?: boolean;
  mfaSetupRequired?: boolean;
  mfaToken?: string;
}

export interface SecurityPolicy {
  requireMfaForSuperAdmin: boolean;
  sessionTimeoutMinutes: number;
  updatedAt: string;
}

let inMemoryToken: string | null = null;
const API_BASE_URL_KEY = 'gavalter.apiBaseUrl';

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const savedUrl = window.localStorage.getItem(API_BASE_URL_KEY)?.trim();
    if (savedUrl) return savedUrl.replace(/\/+$/, '');
  }
  return import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') ?? '';
}

export function saveApiBaseUrl(value: string): void {
  const parsed = new URL(value.trim());
  const isLocalDevelopment =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !isLocalDevelopment) {
    throw new Error('Use an HTTPS API address. HTTP is allowed only for localhost development.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Enter only the API server origin, without credentials, query, or fragment.');
  }
  const baseUrl = parsed.toString().replace(/\/+$/, '');
  window.localStorage.setItem(API_BASE_URL_KEY, baseUrl);
}

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  let res: Response;
  try {
    res = await fetch(`${getApiBaseUrl()}${path}`, {
      ...options,
      headers,
    });
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(
        `Cannot reach the GAVALTER API${getApiBaseUrl() ? ` at ${getApiBaseUrl()}` : ''}. Check the HTTPS address and network connection.`
      );
    }
    throw err;
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message = data && typeof data.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new Error(message);
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The API returned an empty or invalid response. Check the API address and try again.');
  }

  return data as T;
}

export const api = {
  authStatus: () => request<AuthStatusResponse>('/api/auth/status'),
  setupAdmin: (payload: { name: string; email: string; password: string }) =>
    request<AuthSuccessResponse>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    request<AuthSuccessResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  me: () => request<{ user: AuthUser }>('/api/auth/me'),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getOverview: () => request<OverviewSummary>('/api/overview'),

  getLeads: () => request<{ leads: Lead[] }>('/api/leads'),
  createLead: (payload: Partial<Lead>) =>
    request<{ lead: Lead }>('/api/leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateLead: (id: string, payload: Partial<Lead>) =>
    request<{ lead: Lead }>(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteLead: (id: string) =>
    request<{ ok: boolean }>(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  importLeads: (rows: CsvImportLeadInput[], skipDuplicates = true) =>
    request<{ importedCount: number; skippedDuplicates: number; skippedEmpty: number }>(
      '/api/leads/import',
      {
        method: 'POST',
        body: JSON.stringify({ rows, skipDuplicates }),
      }
    ),
  previewDuplicates: () => request<DuplicatePreviewResult>('/api/leads/duplicates'),
  deduplicateLeads: () =>
    request<{ mergedGroups: number; removedCount: number }>('/api/leads/deduplicate', {
      method: 'POST',
    }),
  addLeadLog: (leadId: string, payload: { type: LogType; summary: string; dueDate?: string | null }) =>
    request<{ lead: Lead }>(`/api/leads/${encodeURIComponent(leadId)}/logs`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  toggleFollowUp: (leadId: string, logId: string, completed: boolean) =>
    request<{ lead: Lead }>(
      `/api/leads/${encodeURIComponent(leadId)}/logs/${encodeURIComponent(logId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ completed }),
      }
    ),

  updateProduct: (
    id: string,
    payload: Partial<{
      unitPriceUgx: number;
      supplierCostUgx: number;
      deliveryCostUgx: number;
      supplierName: string;
      supplierVerification: SupplierVerificationStatus;
      notes: string;
    }>
  ) =>
    request<{ product: Product }>(`/api/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  aiStatus: () =>
    request<{
      geminiConfigured: boolean;
      supabaseConfigured: boolean;
      storageMode: 'supabase_rls' | 'local_workspace';
      model: string;
      readOnly: boolean;
    }>('/api/ai/status'),

  aiChat: (payload: AiChatRequest) =>
    request<AiStructuredResponse>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  aiIntelligence: (payload: {
    capability: IntelligenceCapability;
    channel?: 'whatsapp' | 'email' | 'objection_handling' | 'conversion_analysis';
    targetLeadName?: string;
    customPrompt?: string;
  }) =>
    request<IntelligenceResponse>('/api/ai/intelligence', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  aiTestConnection: () =>
    request<AiConnectionTestReport>('/api/ai/test-connection', {
      method: 'POST',
    }),

  aiPrepareQuote: (payload: {
    customerName?: string;
    productId?: string;
    leadId?: string;
    quantity: number;
    deliveryFeeUgx?: number;
    notes?: string;
  }) =>
    request<PreparedQuoteResult>('/api/ai/prepare-quote', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Final Phase APIs
  getProducts: () => request<{ products: Product[] }>('/api/products'),
  createProduct: (payload: Partial<Product> & { name: string; sku: string }) =>
    request<{ product: Product }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteProduct: (id: string) =>
    request<{ ok: boolean }>(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getOrders: () => request<{ orders: Order[] }>('/api/orders'),
  createOrder: (payload: {
    leadId?: string | null;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    productId?: string | null;
    productName: string;
    quantity: number;
    unitPriceUgx: number;
    deliveryFeeUgx?: number;
    amountPaidUgx?: number;
    paymentMethod?: string;
    paymentReference?: string;
    deliveryAddress?: string;
    deliveryStatus?: DeliveryStatus;
    status?: OrderStatus;
    notes?: string;
  }) =>
    request<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOrder: (
    id: string,
    payload: Partial<{
      status: OrderStatus;
      deliveryStatus: DeliveryStatus;
      amountPaidUgx: number;
      paymentMethod: string;
      paymentReference: string;
      deliveryAddress: string;
      deliveryFeeUgx: number;
      notes: string;
    }>
  ) =>
    request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteOrder: (id: string) =>
    request<{ ok: boolean }>(`/api/orders/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getApprovals: () => request<{ approvals: ApprovalRequest[] }>('/api/approvals'),
  createApproval: (payload: {
    actionType: ApprovalActionType;
    title: string;
    summary: string;
    source: 'ai' | 'user';
    payload: Record<string, unknown>;
  }) =>
    request<{ approval: ApprovalRequest }>('/api/approvals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  decideApproval: (id: string, decision: 'approve' | 'reject', reviewNote = '') =>
    request<{ approval: ApprovalRequest }>(`/api/approvals/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, reviewNote }),
    }),

  getAnalytics: () => request<AnalyticsSummary>('/api/analytics'),

  getTeam: () => request<{ members: TeamMember[] }>('/api/team'),
  createTeamMember: (payload: { name: string; email: string; password: string; role: UserRole }) =>
    request<{ member: TeamMember }>('/api/team', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTeamRole: (id: string, role: UserRole) =>
    request<{ member: TeamMember }>(`/api/team/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  getAuditLog: () => request<{ entries: AuditEntry[] }>('/api/audit'),

  getSettings: () => request<{ settings: BusinessSettings }>('/api/settings'),
  updateSettings: (payload: Partial<BusinessSettings>) =>
    request<{ settings: BusinessSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Complete Business OS: Customers, Suppliers, Procurement, Expenses/P&L, Warranty, Traceability
  getCustomers: () => request<{ customers: Customer[] }>('/api/customers'),
  createCustomer: (payload: Partial<Customer> & { companyName: string }) =>
    request<{ customer: Customer }>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  convertLeadToCustomer: (leadId: string) =>
    request<{ customer: Customer; alreadyConverted?: boolean }>(
      `/api/customers/from-lead/${encodeURIComponent(leadId)}`,
      { method: 'POST' }
    ),
  deleteCustomer: (id: string) =>
    request<{ ok: boolean }>(`/api/customers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getSuppliers: () => request<{ suppliers: Supplier[] }>('/api/suppliers'),
  createSupplier: (payload: Partial<Supplier> & { name: string }) =>
    request<{ supplier: Supplier }>('/api/suppliers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSupplier: (id: string) =>
    request<{ ok: boolean }>(`/api/suppliers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getSupplierQuotes: () => request<{ quotes: SupplierQuote[] }>('/api/supplier-quotes'),
  createSupplierQuote: (payload: {
    supplierId?: string | null;
    supplierName: string;
    productId?: string | null;
    productName: string;
    moq?: number;
    unitCostUgx: number;
    freightCostUgx?: number;
    customsTaxUgx?: number;
    localDeliveryUgx?: number;
    leadTimeDays?: number;
    validUntil?: string | null;
    status?: SupplierQuoteStatus;
    notes?: string;
  }) =>
    request<{ quote: SupplierQuote }>('/api/supplier-quotes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getExpenses: () => request<{ expenses: Expense[] }>('/api/expenses'),
  createExpense: (payload: {
    title: string;
    category: ExpenseCategory;
    amountUgx: number;
    orderId?: string | null;
    supplierId?: string | null;
    paymentMethod?: string;
    reference?: string;
    incurredDate?: string;
    notes?: string;
  }) =>
    request<{ expense: Expense }>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getFinancePnl: () => request<FinancePnlSummary>('/api/finance/pnl'),

  getWarrantyClaims: () => request<{ claims: WarrantyClaim[] }>('/api/warranty-claims'),
  createWarrantyClaim: (payload: {
    type: WarrantyType;
    orderId?: string | null;
    customerId?: string | null;
    customerName: string;
    productId?: string | null;
    productName?: string;
    serialNumber?: string;
    issueSummary: string;
    resolutionNotes?: string;
  }) =>
    request<{ claim: WarrantyClaim }>('/api/warranty-claims', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateWarrantyClaim: (
    id: string,
    payload: Partial<{ status: WarrantyStatus; resolutionNotes: string }>
  ) =>
    request<{ claim: WarrantyClaim }>(`/api/warranty-claims/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getTraceability: (entityId: string) =>
    request<TraceabilityReport>(`/api/trace/${encodeURIComponent(entityId)}`),

  // Security Policy & TOTP MFA
  getSecurityPolicy: () => request<{ policy: SecurityPolicy }>('/api/security/policy'),
  updateSecurityPolicy: (payload: Partial<Pick<SecurityPolicy, 'requireMfaForSuperAdmin' | 'sessionTimeoutMinutes'>>) =>
    request<{ policy: SecurityPolicy }>('/api/security/policy', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  mfaStatus: () => request<MfaStatus & { localAccount?: boolean }>('/api/auth/mfa/status'),
  mfaEnroll: () =>
    request<{ secret: string; otpauthUri: string }>('/api/auth/mfa/enroll', { method: 'POST' }),
  mfaVerifyEnroll: (code: string) =>
    request<{ enabled: boolean; recoveryCodes: string[] }>('/api/auth/mfa/verify-enroll', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  mfaChallenge: (mfaToken: string, code: string) =>
    request<{ token: string; user: AuthUser }>('/api/auth/mfa/challenge', {
      method: 'POST',
      body: JSON.stringify({ mfaToken, code }),
    }),
  mfaDisable: (code: string) =>
    request<{ enabled: boolean }>('/api/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  // Google Sheets Auto-Sync (passes client-side OAuth access token via header)
  getSheetsStatus: () =>
    request<{ config: GoogleSheetsConfig; tabs: GoogleSheetsTabName[] }>('/api/integrations/sheets/status'),
  updateSheetsConfig: (payload: Partial<{ spreadsheetId: string; spreadsheetTitle: string; autoSyncEnabled: boolean }>) =>
    request<{ config: GoogleSheetsConfig }>('/api/integrations/sheets/config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createSpreadsheet: (googleAccessToken: string, title?: string) =>
    request<{ config: GoogleSheetsConfig }>('/api/integrations/sheets/create', {
      method: 'POST',
      headers: { 'X-Google-Access-Token': googleAccessToken },
      body: JSON.stringify({ title }),
    }),
  testSheetsConnection: (googleAccessToken: string, spreadsheetId?: string) =>
    request<{ ok: boolean; title: string; tabsFound: string[]; latencyMs: number; config: GoogleSheetsConfig }>(
      '/api/integrations/sheets/test',
      {
        method: 'POST',
        headers: { 'X-Google-Access-Token': googleAccessToken },
        body: JSON.stringify({ spreadsheetId }),
      }
    ),
  syncToSheets: (googleAccessToken: string, spreadsheetId?: string) =>
    request<{ ok: boolean; tabCounts: Record<string, number>; durationMs: number; config: GoogleSheetsConfig }>(
      '/api/integrations/sheets/sync',
      {
        method: 'POST',
        headers: { 'X-Google-Access-Token': googleAccessToken },
        body: JSON.stringify({ spreadsheetId }),
      }
    ),

  // Helper for replaying queued offline mutations with Bearer token
  rawRequest: <T = unknown>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) =>
    request<T>(path, {
      method,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
};
