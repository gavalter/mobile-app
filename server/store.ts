import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  ActivityItem,
  ApprovalRequest,
  AuditEntry,
  BusinessSettings,
  Customer,
  Expense,
  GoogleSheetsConfig,
  Lead,
  Order,
  Product,
  Supplier,
  SupplierQuote,
  UserRole,
  WarrantyClaim,
} from '../src/types.ts';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
}

export interface SecurityPolicy {
  sessionTimeoutMinutes: number;
  updatedAt: string;
}

export interface StoreState {
  users: StoredUser[];
  leads: Lead[];
  customers: Customer[];
  suppliers: Supplier[];
  supplierQuotes: SupplierQuote[];
  products: Product[];
  orders: Order[];
  expenses: Expense[];
  warrantyClaims: WarrantyClaim[];
  approvals: ApprovalRequest[];
  settings: BusinessSettings;
  securityPolicy: SecurityPolicy;
  sheetSync: GoogleSheetsConfig;
  activities: ActivityItem[];
  auditLog: AuditEntry[];
  ordersCount: number;
  totalSalesUgx: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'gavalter-store.json');

function assertSafePath(target: string): void {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Unsafe storage path blocked');
  }
}

export function defaultBusinessSettings(): BusinessSettings {
  return {
    businessName: 'GAVALTER Industrial Supplies',
    tagline: 'Coding, sealing, filling & packaging equipment',
    location: 'Kampala, Uganda',
    contactEmail: '',
    contactPhone: '',
    currency: 'UGX',
    quoteValidityDays: 14,
    paymentInstructions: '',
    deliveryPolicy: '',
    updatedAt: new Date().toISOString(),
  };
}

export function defaultSecurityPolicy(): SecurityPolicy {
  return {
    sessionTimeoutMinutes: 60 * 24 * 7,
    updatedAt: new Date().toISOString(),
  };
}

export function defaultGoogleSheetsConfig(): GoogleSheetsConfig {
  return {
    spreadsheetId: '',
    spreadsheetTitle: 'GAVALTER AI Master Sync',
    spreadsheetUrl: '',
    autoSyncEnabled: false,
    lastSyncedAt: null,
    lastTestAt: null,
    lastTestOk: false,
    lastError: '',
    tabCounts: {},
    history: [],
  };
}

function createInitialState(): StoreState {
  const now = new Date().toISOString();
  return {
    users: [],
    leads: [],
    customers: [],
    suppliers: [],
    supplierQuotes: [],
    products: [
      {
        id: 'prod-handheld-printer',
        name: 'Handheld Inkjet Batch Printer',
        category: 'Coding & Marking',
        sku: 'GVL-TIJ-01',
        isLeadProduct: true,
        unitPriceUgx: 0,
        supplierCostUgx: 0,
        deliveryCostUgx: 0,
        supplierName: '',
        supplierVerification: 'unverified',
        notes: 'Lead product for batch codes, expiry dates, and logos on cartons, bottles, and pouches. Enter real UGX costs and selling price when supplier quotes are confirmed.',
        updatedAt: now,
      },
    ],
    orders: [],
    expenses: [],
    warrantyClaims: [],
    approvals: [],
    settings: defaultBusinessSettings(),
    securityPolicy: defaultSecurityPolicy(),
    sheetSync: defaultGoogleSheetsConfig(),
    activities: [],
    auditLog: [],
    ordersCount: 0,
    totalSalesUgx: 0,
  };
}

let cachedState: StoreState | null = null;

export function recomputeOrderTotals(state: StoreState): void {
  const confirmed = state.orders.filter(
    (o) =>
      o.status === 'paid' ||
      o.status === 'dispatched' ||
      o.status === 'delivered' ||
      /paid|completed|success/i.test(o.paymentStatus || '')
  );
  state.ordersCount = confirmed.length;
  state.totalSalesUgx = confirmed.reduce((sum, o) => {
    const computed = o.quantity * o.unitPriceUgx + (o.deliveryFeeUgx || 0);
    if (computed > 0) return sum + computed;
    return sum + (o.totalAmount !== undefined && Number.isFinite(o.totalAmount) ? Math.max(0, o.totalAmount) : 0);
  }, 0);
}

export function loadStore(): StoreState {
  if (cachedState) {
    return cachedState;
  }
  assertSafePath(STORE_FILE);
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreState>;
      const base = createInitialState();
      const sanitizeUser = (rawUser: Record<string, unknown>): StoredUser => ({
        id: String(rawUser.id || ''),
        name: String(rawUser.name || ''),
        email: String(rawUser.email || ''),
        role: (rawUser.role === 'admin' ? 'admin' : 'sales') as UserRole,
        passwordHash: String(rawUser.passwordHash || ''),
        passwordSalt: String(rawUser.passwordSalt || ''),
        createdAt: String(rawUser.createdAt || new Date().toISOString()),
      });
      const rawPolicy = parsed.securityPolicy as Partial<SecurityPolicy> | undefined;
      cachedState = {
        users: Array.isArray(parsed.users)
          ? (parsed.users as unknown as Record<string, unknown>[]).map(sanitizeUser)
          : [],
        leads: Array.isArray(parsed.leads) ? parsed.leads : [],
        customers: Array.isArray(parsed.customers) ? parsed.customers : [],
        suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : [],
        supplierQuotes: Array.isArray(parsed.supplierQuotes) ? parsed.supplierQuotes : [],
        products: Array.isArray(parsed.products) && parsed.products.length > 0 ? parsed.products : base.products,
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        warrantyClaims: Array.isArray(parsed.warrantyClaims) ? parsed.warrantyClaims : [],
        approvals: Array.isArray(parsed.approvals) ? parsed.approvals : [],
        settings: parsed.settings ? { ...defaultBusinessSettings(), ...parsed.settings } : base.settings,
        securityPolicy: rawPolicy
          ? {
              sessionTimeoutMinutes:
                typeof rawPolicy.sessionTimeoutMinutes === 'number' && rawPolicy.sessionTimeoutMinutes >= 15
                  ? rawPolicy.sessionTimeoutMinutes
                  : defaultSecurityPolicy().sessionTimeoutMinutes,
              updatedAt: typeof rawPolicy.updatedAt === 'string' ? rawPolicy.updatedAt : new Date().toISOString(),
            }
          : base.securityPolicy,
        sheetSync: parsed.sheetSync
          ? { ...defaultGoogleSheetsConfig(), ...parsed.sheetSync }
          : base.sheetSync,
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
        ordersCount: 0,
        totalSalesUgx: 0,
      };
      recomputeOrderTotals(cachedState);
      return cachedState;
    }
  } catch (err) {
    console.error('Failed to read store file, initializing clean state:', err);
  }
  cachedState = createInitialState();
  saveStore(cachedState);
  return cachedState;
}

export function saveStore(state: StoreState): void {
  recomputeOrderTotals(state);
  assertSafePath(STORE_FILE);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpFile = path.resolve(DATA_DIR, `gavalter-store.${crypto.randomBytes(6).toString('hex')}.tmp`);
  assertSafePath(tmpFile);
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, STORE_FILE);
  cachedState = state;
}

export function appendActivity(
  state: StoreState,
  entry: Omit<ActivityItem, 'id' | 'createdAt'>
): void {
  state.activities.unshift({
    id: crypto.randomUUID(),
    actorName: entry.actorName,
    action: entry.action,
    target: entry.target,
    category: entry.category,
    createdAt: new Date().toISOString(),
  });
  if (state.activities.length > 200) {
    state.activities = state.activities.slice(0, 200);
  }
}

export function appendAudit(
  state: StoreState,
  entry: Omit<AuditEntry, 'id' | 'createdAt'>
): void {
  state.auditLog.unshift({
    id: crypto.randomUUID(),
    ...entry,
    createdAt: new Date().toISOString(),
  });
  if (state.auditLog.length > 1000) {
    state.auditLog = state.auditLog.slice(0, 1000);
  }
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('256')) return digits;
  if (digits.startsWith('0') && digits.length >= 10) return `256${digits.slice(1)}`;
  return digits;
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}
