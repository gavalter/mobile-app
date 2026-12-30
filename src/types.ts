export type UserRole = 'admin' | 'sales';

export type PermissionKey =
  | 'leads:write'
  | 'leads:delete'
  | 'orders:quote'
  | 'orders:confirm_payment'
  | 'products:write'
  | 'finance:manage'
  | 'approvals:decide'
  | 'team:manage'
  | 'security:manage'
  | 'integrations:manage'
  | 'audit:read';

export type LeadStage =
  | 'new'
  | 'contacted'
  | 'qualified'
  | 'quoted'
  | 'won'
  | 'lost';

export type LogType = 'note' | 'call' | 'followup' | 'email' | 'visit';

export type SupplierVerificationStatus = 'unverified' | 'pending' | 'verified';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface LeadLogEntry {
  id: string;
  type: LogType;
  summary: string;
  dueDate?: string | null;
  completed: boolean;
  createdBy: string;
  createdAt: string;
}

export interface Lead {
  id: string;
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
  logs: LeadLogEntry[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  sku: string;
  isLeadProduct: boolean;
  unitPriceUgx: number;
  supplierCostUgx: number;
  deliveryCostUgx: number;
  supplierName: string;
  supplierVerification: SupplierVerificationStatus;
  stockQty?: number;
  lowStockThreshold?: number;
  notes: string;
  updatedAt: string;
}

export interface ActivityItem {
  id: string;
  actorName: string;
  action: string;
  target: string;
  category: 'lead' | 'product' | 'auth' | 'import' | 'system';
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface OverviewSummary {
  totalSalesUgx: number;
  ordersCount: number;
  pipelineValueUgx: number;
  activeLeadsCount: number;
  totalLeadsCount: number;
  dueTodayCount: number;
  overdueCount: number;
  stageBreakdown: Array<{ stage: LeadStage; label: string; count: number; valueUgx: number }>;
  todayFollowUps: Array<{
    leadId: string;
    companyName: string;
    contactName: string;
    phone: string;
    dueAt: string;
    source: 'lead' | 'log';
    logId?: string;
    summary: string;
    overdue: boolean;
  }>;
  products: Product[];
  recentActivity: ActivityItem[];
}

export interface DuplicatePreviewResult {
  groups: number;
  duplicateCount: number;
  pairs: Array<{
    key: string;
    keepId: string;
    keepCompany: string;
    removeIds: string[];
    removeCompanies: string[];
    reason: string;
  }>;
}

export interface CsvImportLeadInput {
  companyName?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  location?: string;
  industry?: string;
  source?: string;
  stage?: string;
  productInterest?: string;
  estimatedValueUgx?: number | string;
  nextFollowUpAt?: string;
  notes?: string;
}

export type AppPage =
  | 'overview'
  | 'intelligence'
  | 'approvals'
  | 'leads'
  | 'products'
  | 'outreach'
  | 'orders'
  | 'operations'
  | 'analytics'
  | 'integrations'
  | 'roles';

export type AiResponseMode = 'general' | 'data_read' | 'summary' | 'action_blocked';

export interface AiChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiChatRequest {
  message: string;
  contextPage?: AppPage;
  history?: AiChatHistoryTurn[];
}

export interface AiStructuredResponse {
  answer: string;
  mode: AiResponseMode;
  keyPoints: string[];
  sourcesUsed: string[];
  warnings: string[];
  suggestedFollowUps: string[];
  readOnlyNotice: boolean;
  meta: {
    model: string;
    storageMode: 'supabase_rls' | 'local_workspace';
    userRole: UserRole;
    latencyMs: number;
    generatedAt: string;
  };
}

export interface ConnectionCheckResult {
  name: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
}

export interface AiConnectionTestReport {
  overallOk: boolean;
  testedAt: string;
  checks: {
    auth: ConnectionCheckResult;
    supabase: ConnectionCheckResult;
    authorizedData: ConnectionCheckResult;
    gemini: ConnectionCheckResult;
  };
}

export type IntelligenceCapability =
  | 'lead_intelligence'
  | 'sales_intelligence'
  | 'financial_intelligence'
  | 'executive_briefing';

export type LeadTemperature = 'high_potential' | 'interested' | 'cold' | 'unresponsive';

export interface LeadIntelligenceItem {
  companyName: string;
  stage: string;
  temperature: LeadTemperature;
  priorityRank: number;
  reasoning: string;
  buyingSignals: string[];
  recommendedNextAction: string;
  suggestedFollowUpDate: string;
}

export interface LeadIntelligenceResult {
  capability: 'lead_intelligence';
  summary: string;
  rankedLeads: LeadIntelligenceItem[];
  segments: {
    highPotential: number;
    interested: number;
    cold: number;
    unresponsive: number;
  };
  emptyNotice: boolean;
  sourcesUsed: string[];
  warnings: string[];
  meta: AiStructuredResponse['meta'];
}

export interface SalesIntelligenceResult {
  capability: 'sales_intelligence';
  channel: 'whatsapp' | 'email' | 'objection_handling' | 'conversion_analysis';
  targetLeadName: string;
  subject: string;
  draftMessage: string;
  objectionResponses: Array<{ objection: string; response: string }>;
  followUpStrategy: string[];
  conversionInsights: string[];
  sourcesUsed: string[];
  warnings: string[];
  meta: AiStructuredResponse['meta'];
}

export interface FinancialProductBreakdown {
  id: string;
  name: string;
  sku: string;
  isLeadProduct: boolean;
  unitPriceUgx: number;
  supplierCostUgx: number;
  deliveryCostUgx: number;
  landedCostUgx: number;
  grossProfitUgx: number;
  grossMarginPct: number | null;
  supplierVerification: SupplierVerificationStatus;
  pricingComplete: boolean;
}

export interface FinancialIntelligenceResult {
  capability: 'financial_intelligence';
  deterministic: {
    totalSalesUgx: number;
    confirmedOrdersCount: number;
    pipelineValueUgx: number;
    quotedValueUgx: number;
    products: FinancialProductBreakdown[];
  };
  aiSummary: string;
  keyFindings: string[];
  dataGaps: string[];
  recommendations: string[];
  sourcesUsed: string[];
  warnings: string[];
  meta: AiStructuredResponse['meta'];
}

export interface ExecutiveBriefingResult {
  capability: 'executive_briefing';
  headline: string;
  briefing: string;
  statusSnapshot: {
    outstandingLeads: number;
    followUpsDueOrOverdue: number;
    quotedLeads: number;
    confirmedOrders: number;
    salesUgx: number;
  };
  urgentIssues: string[];
  topPriorities: Array<{ rank: number; priority: string; why: string }>;
  sourcesUsed: string[];
  warnings: string[];
  meta: AiStructuredResponse['meta'];
}

export type IntelligenceResponse =
  | LeadIntelligenceResult
  | SalesIntelligenceResult
  | FinancialIntelligenceResult
  | ExecutiveBriefingResult;

// --- Final Phase: Quotations, Orders, Payments & Logistics ---
export type OrderStatus =
  | 'quote'
  | 'awaiting_payment'
  | 'paid'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export type DeliveryStatus = 'pending' | 'packing' | 'dispatched' | 'delivered';

export interface Order {
  id: string;
  orderNumber: string;
  leadId: string | null;
  customerId?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  productId: string | null;
  productName: string;
  quantity: number;
  unitPriceUgx: number;
  deliveryFeeUgx: number;
  amountPaidUgx: number;
  paymentMethod: string;
  paymentReference: string;
  deliveryAddress: string;
  deliveryStatus: DeliveryStatus;
  status: OrderStatus;
  notes: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  // Optional read-only fields from the shared GAVALTER website storefront (public.orders)
  orderReference?: string;
  selarReference?: string;
  selarTransactionId?: string;
  paymentStatus?: string;
  shippingAddress?: string;
  shippingInfo?: string | Record<string, unknown> | null;
  shippingCost?: number;
  totalAmount?: number;
}

// --- Final Phase: Human-in-the-loop Approval Queue ---
export type ApprovalActionType =
  | 'send_whatsapp'
  | 'send_email'
  | 'update_product_price'
  | 'delete_lead'
  | 'confirm_order_payment'
  | 'create_quote';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'executed';

export interface ApprovalRequest {
  id: string;
  actionType: ApprovalActionType;
  title: string;
  summary: string;
  source: 'ai' | 'user';
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  requestedById: string;
  requestedByName: string;
  reviewedById: string | null;
  reviewedByName: string | null;
  reviewNote: string;
  executionResult: string;
  createdAt: string;
  reviewedAt: string | null;
}

// --- Final Phase: Business Settings, Team & Analytics ---
export interface BusinessSettings {
  businessName: string;
  tagline: string;
  location: string;
  contactEmail: string;
  contactPhone: string;
  currency: string;
  quoteValidityDays: number;
  paymentInstructions: string;
  deliveryPolicy: string;
  updatedAt: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface AnalyticsSummary {
  totalLeads: number;
  activeLeads: number;
  wonLeads: number;
  lostLeads: number;
  conversionRatePct: number;
  pipelineValueUgx: number;
  quotedValueUgx: number;
  confirmedOrdersCount: number;
  confirmedRevenueUgx: number;
  totalCollectedUgx: number;
  outstandingBalanceUgx: number;
  stageCounts: Array<{ stage: LeadStage; label: string; count: number; valueUgx: number }>;
  sourceBreakdown: Array<{ source: string; count: number; valueUgx: number }>;
  orderStatusBreakdown: Array<{ status: OrderStatus; label: string; count: number; totalUgx: number }>;
  deliveryStatusBreakdown: Array<{ status: DeliveryStatus; label: string; count: number }>;
  productReadiness: {
    totalProducts: number;
    pricedProducts: number;
    verifiedSuppliers: number;
  };
  pendingApprovalsCount: number;
}

export interface PreparedQuoteResult {
  customerName: string;
  productName: string;
  quantity: number;
  unitPriceUgx: number;
  deliveryFeeUgx: number;
  subtotalUgx: number;
  totalUgx: number;
  validityDays: number;
  coverMessage: string;
  terms: string[];
  assumptions: string[];
  pricingMissing: boolean;
  meta: AiStructuredResponse['meta'];
}

// --- Complete Business OS Entities (Unique IDs & Cross-Entity Traceability) ---
export interface Customer {
  id: string;
  leadId: string | null;
  companyName: string;
  contactName: string;
  phone: string;
  email: string;
  location: string;
  industry: string;
  taxId: string;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  country: string;
  city: string;
  categories: string;
  leadTimeDays: number;
  verification: SupplierVerificationStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type SupplierQuoteStatus = 'requested' | 'received' | 'accepted' | 'rejected' | 'expired';

export interface SupplierQuote {
  id: string;
  referenceNumber: string;
  supplierId: string | null;
  supplierName: string;
  productId: string | null;
  productName: string;
  moq: number;
  unitCostUgx: number;
  freightCostUgx: number;
  customsTaxUgx: number;
  localDeliveryUgx: number;
  landedUnitCostUgx: number;
  leadTimeDays: number;
  validUntil: string | null;
  status: SupplierQuoteStatus;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type ExpenseCategory =
  | 'procurement'
  | 'shipping'
  | 'customs'
  | 'local_delivery'
  | 'marketing'
  | 'operations'
  | 'salaries'
  | 'warranty'
  | 'other';

export interface Expense {
  id: string;
  title: string;
  category: ExpenseCategory;
  amountUgx: number;
  orderId: string | null;
  supplierId: string | null;
  paymentMethod: string;
  reference: string;
  incurredDate: string;
  notes: string;
  approvedBy: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type WarrantyStatus = 'open' | 'inspecting' | 'repairing' | 'resolved' | 'closed';
export type WarrantyType = 'warranty' | 'complaint' | 'maintenance' | 'return';

export interface WarrantyClaim {
  id: string;
  ticketNumber: string;
  type: WarrantyType;
  status: WarrantyStatus;
  orderId: string | null;
  customerId: string | null;
  customerName: string;
  productId: string | null;
  productName: string;
  serialNumber: string;
  issueSummary: string;
  resolutionNotes: string;
  reportedAt: string;
  resolvedAt: string | null;
  createdBy: string;
  updatedAt: string;
}

export interface FinancePnlSummary {
  confirmedRevenueUgx: number;
  collectedPaymentsUgx: number;
  outstandingReceivablesUgx: number;
  estimatedCogsUgx: number;
  totalExpensesUgx: number;
  grossProfitUgx: number;
  grossMarginPct: number;
  netOperatingProfitUgx: number;
  expensesByCategory: Array<{ category: ExpenseCategory; amountUgx: number }>;
  openWarrantyCount: number;
}

export interface TraceabilityReport {
  lead: Lead | null;
  customer: Customer | null;
  orders: Order[];
  expenses: Expense[];
  warrantyClaims: WarrantyClaim[];
}

// --- Google Sheets Auto-Sync ---
export type GoogleSheetsTabName =
  | 'Leads'
  | 'Outreach'
  | 'Customers'
  | 'Products'
  | 'Suppliers'
  | 'Quotations'
  | 'Orders'
  | 'Payments'
  | 'Expenses'
  | 'Logistics'
  | 'Sales reports';

export interface GoogleSheetsSyncLogEntry {
  id: string;
  spreadsheetId: string;
  status: 'success' | 'error' | 'test_ok';
  syncedBy: string;
  tabCounts: Record<string, number>;
  errorMessage: string;
  durationMs: number;
  createdAt: string;
}

export interface GoogleSheetsConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  autoSyncEnabled: boolean;
  lastSyncedAt: string | null;
  lastTestAt: string | null;
  lastTestOk: boolean;
  lastError: string;
  tabCounts: Record<string, number>;
  history: GoogleSheetsSyncLogEntry[];
}


