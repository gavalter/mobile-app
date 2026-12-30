import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  appendActivity,
  appendAudit,
  loadStore,
  normalizeEmail,
  normalizePhone,
  saveStore,
} from './server/store.ts';
import {
  checkLoginLockout,
  clearFailedLogins,
  clearFailedLoginsForEmail,
  clearSessionCookie,
  hashPassword,
  isSessionSecretConfigured,
  recordFailedLogin,
  requireAdmin,
  requireAuth,
  revokeToken,
  setSessionCookie,
  signToken,
  timingSafeEqualString,
  toPublicUser,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  isSupabaseConfigured,
  probeSupabaseConnection,
  sbAddLeadLog,
  sbAdminResetPassword,
  sbAppendAudit,
  sbChangePassword,
  sbCreateLead,
  sbDeduplicateLeads,
  sbDeleteLead,
  sbImportLeads,
  sbListLeads,
  sbListProducts,
  sbLogin,
  sbNeedsSetup,
  sbOrdersTotals,
  sbRecentActivity,
  sbSetupAdmin,
  sbTestUserScopedAccess,
  sbToggleFollowUp,
  sbUpdateLead,
  sbUpdateProduct,
} from './server/supabase.ts';
import {
  AI_MODEL,
  checkAiRateLimit,
  isGeminiConfigured,
  runAuthorizedAiChat,
  runIntelligenceCapability,
  testGeminiAvailability,
} from './server/ai.ts';
import { registerFinalPhaseRoutes } from './server/final-routes.ts';
import { registerOsRoutes } from './server/os-routes.ts';
import type {
  ActivityItem,
  AiConnectionTestReport,
  CsvImportLeadInput,
  DuplicatePreviewResult,
  Lead,
  LeadStage,
  LogType,
  OverviewSummary,
  Product,
  SupplierVerificationStatus,
} from './src/types.ts';

const VALID_STAGES: LeadStage[] = ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost'];
const VALID_LOG_TYPES: LogType[] = ['note', 'call', 'followup', 'email', 'visit'];
const VALID_VERIFICATION: SupplierVerificationStatus[] = ['unverified', 'pending', 'verified'];

const STAGE_LABELS: Record<LeadStage, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  quoted: 'Quoted',
  won: 'Won',
  lost: 'Lost',
};

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.round(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.]/g, '');
    const parsed = Number.parseFloat(cleaned);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.round(parsed);
    }
  }
  return 0;
}

function sanitizeStage(value: unknown): LeadStage {
  const s = sanitizeText(value, 32).toLowerCase();
  if ((VALID_STAGES as string[]).includes(s)) return s as LeadStage;
  if (s === 'lead' || s === 'prospect') return 'new';
  if (s === 'follow-up' || s === 'followup' || s === 'reached') return 'contacted';
  if (s === 'warm' || s === 'hot' || s === 'interested') return 'qualified';
  if (s === 'quote' || s === 'proposal') return 'quoted';
  if (s === 'closed' || s === 'closed won') return 'won';
  if (s === 'closed lost' || s === 'inactive') return 'lost';
  return 'new';
}

function sanitizeDateString(value: unknown): string | null {
  const raw = sanitizeText(value, 40);
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() ?? '';
}

function getEnvAdminEmail(): string {
  return (process.env.ADMIN_EMAIL?.trim() || 'admin@gavalter.ug').toLowerCase();
}

function computeDuplicateGroups(leads: Lead[]): DuplicatePreviewResult {
  const visited = new Set<string>();
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let cur = id;
    while (parent.get(cur) && parent.get(cur) !== cur) {
      cur = parent.get(cur)!;
    }
    return cur;
  };
  const union = (a: string, b: string): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const lead of leads) parent.set(lead.id, lead.id);

  const byPhone = new Map<string, string>();
  const byEmail = new Map<string, string>();
  const byCompanyContact = new Map<string, string>();
  const reasons = new Map<string, Set<string>>();

  const addReason = (id: string, reason: string) => {
    const root = find(id);
    const set = reasons.get(root) ?? new Set<string>();
    set.add(reason);
    reasons.set(root, set);
  };

  for (const lead of leads) {
    const phoneKey = normalizePhone(lead.phone);
    if (phoneKey.length >= 7) {
      const existing = byPhone.get(phoneKey);
      if (existing) {
        union(existing, lead.id);
        addReason(existing, 'Matching phone');
      } else {
        byPhone.set(phoneKey, lead.id);
      }
    }
    const emailKey = normalizeEmail(lead.email);
    if (emailKey.includes('@')) {
      const existing = byEmail.get(emailKey);
      if (existing) {
        union(existing, lead.id);
        addReason(existing, 'Matching email');
      } else {
        byEmail.set(emailKey, lead.id);
      }
    }
    const nameKey = `${lead.companyName.trim().toLowerCase()}|${lead.contactName.trim().toLowerCase()}`;
    if (lead.companyName.trim()) {
      const existing = byCompanyContact.get(nameKey);
      if (existing) {
        union(existing, lead.id);
        addReason(existing, 'Matching company & contact');
      } else {
        byCompanyContact.set(nameKey, lead.id);
      }
    }
  }

  const buckets = new Map<string, Lead[]>();
  for (const lead of leads) {
    const root = find(lead.id);
    const list = buckets.get(root) ?? [];
    list.push(lead);
    buckets.set(root, list);
  }

  const completenessScore = (l: Lead): number => {
    let score = 0;
    if (l.companyName) score += 2;
    if (l.contactName) score += 2;
    if (l.phone) score += 2;
    if (l.email) score += 2;
    if (l.location) score += 1;
    if (l.industry) score += 1;
    if (l.estimatedValueUgx > 0) score += 2;
    if (l.notes) score += 1;
    score += l.logs.length * 2;
    return score;
  };

  const pairs: DuplicatePreviewResult['pairs'] = [];
  let duplicateCount = 0;

  for (const [root, group] of buckets.entries()) {
    if (group.length < 2 || visited.has(root)) continue;
    visited.add(root);
    const sorted = [...group].sort((a, b) => {
      const diff = completenessScore(b) - completenessScore(a);
      if (diff !== 0) return diff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
    const keep = sorted[0]!;
    const remove = sorted.slice(1);
    duplicateCount += remove.length;
    const reasonSet = reasons.get(root);
    pairs.push({
      key: root,
      keepId: keep.id,
      keepCompany: keep.companyName || keep.contactName || 'Unnamed lead',
      removeIds: remove.map((r) => r.id),
      removeCompanies: remove.map((r) => r.companyName || r.contactName || 'Unnamed lead'),
      reason: reasonSet ? Array.from(reasonSet).join(' · ') : 'Duplicate record',
    });
  }

  return {
    groups: pairs.length,
    duplicateCount,
    pairs,
  };
}

function buildOverviewFromData(
  leads: Lead[],
  products: Product[],
  recentActivity: ActivityItem[],
  ordersCount: number,
  totalSalesUgx: number
): OverviewSummary {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 24 * 60 * 60 * 1000 - 1;

  const activeLeads = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
  const pipelineValueUgx = activeLeads.reduce((sum, l) => sum + (l.estimatedValueUgx || 0), 0);

  const stageBreakdown = VALID_STAGES.map((stage) => {
    const matching = leads.filter((l) => l.stage === stage);
    return {
      stage,
      label: STAGE_LABELS[stage],
      count: matching.length,
      valueUgx: matching.reduce((sum, l) => sum + (l.estimatedValueUgx || 0), 0),
    };
  });

  const todayFollowUps: OverviewSummary['todayFollowUps'] = [];
  let dueTodayCount = 0;
  let overdueCount = 0;

  for (const lead of leads) {
    if (lead.stage === 'won' || lead.stage === 'lost') continue;
    if (lead.nextFollowUpAt) {
      const dueTs = new Date(lead.nextFollowUpAt).getTime();
      if (!Number.isNaN(dueTs) && dueTs <= endOfToday) {
        const overdue = dueTs < startOfToday;
        if (overdue) overdueCount += 1;
        else dueTodayCount += 1;
        todayFollowUps.push({
          leadId: lead.id,
          companyName: lead.companyName,
          contactName: lead.contactName,
          phone: lead.phone,
          dueAt: lead.nextFollowUpAt,
          source: 'lead',
          summary: lead.notes ? lead.notes.slice(0, 90) : `Follow up on ${lead.productInterest || 'inquiry'}`,
          overdue,
        });
      }
    }
    for (const log of lead.logs) {
      if (log.type === 'followup' && !log.completed && log.dueDate) {
        const dueTs = new Date(log.dueDate).getTime();
        if (!Number.isNaN(dueTs) && dueTs <= endOfToday) {
          const overdue = dueTs < startOfToday;
          if (overdue) overdueCount += 1;
          else dueTodayCount += 1;
          todayFollowUps.push({
            leadId: lead.id,
            companyName: lead.companyName,
            contactName: lead.contactName,
            phone: lead.phone,
            dueAt: log.dueDate,
            source: 'log',
            logId: log.id,
            summary: log.summary,
            overdue,
          });
        }
      }
    }
  }

  todayFollowUps.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());

  return {
    totalSalesUgx,
    ordersCount,
    pipelineValueUgx,
    activeLeadsCount: activeLeads.length,
    totalLeadsCount: leads.length,
    dueTodayCount,
    overdueCount,
    stageBreakdown,
    todayFollowUps: todayFollowUps.slice(0, 12),
    products,
    recentActivity: recentActivity.slice(0, 12),
  };
}

// Simple in-memory rate limit for auth endpoints
const authAttempts = new Map<string, { count: number; resetAt: number }>();
function checkAuthRateLimit(req: Request, res: Response): boolean {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt < now) {
    authAttempts.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count += 1;
  if (entry.count > 20) {
    res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
    return false;
  }
  return true;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // CORS allowlist for Android Capacitor WebView, APP_URL, and optional custom domains
  const appUrlOrigin = (() => {
    try {
      const raw = (process.env.APP_URL || '').trim();
      return raw ? new URL(raw).origin : '';
    } catch {
      return '';
    }
  })();
  const allowedOrigins = new Set<string>([
    'capacitor://localhost',
    'ionic://localhost',
    'https://localhost',
    ...(process.env.NODE_ENV !== 'production' ? ['http://localhost'] : []),
    ...(appUrlOrigin ? [appUrlOrigin] : []),
    ...(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ]);
  app.use((req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Google-Access-Token, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    if (process.env.NODE_ENV === 'production' && isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'gavalter-ai',
      version: '2.0.0',
      storage: isSupabaseConfigured() ? 'supabase' : 'local',
      supabaseConfigured: isSupabaseConfigured(),
      geminiConfigured: isGeminiConfigured(),
      sessionSecretConfigured: isSessionSecretConfigured(),
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health/supabase', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    const status = await probeSupabaseConnection();
    res.json(status);
  });

  app.get('/api/auth/status', async (_req: Request, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        const needsSetup = await sbNeedsSetup();
        res.json({ needsSetup, hasEnvAdmin: false });
        return;
      } catch {
        res.status(503).json({
          needsSetup: false,
          hasEnvAdmin: false,
          error: 'Could not reach Supabase tables. Make sure supabase/schema.sql has been run.',
        });
        return;
      }
    }

    const state = loadStore();
    const hasEnvAdmin = getEnvAdminPasscode().length > 0;
    const needsSetup = !hasEnvAdmin && state.users.length === 0;
    res.json({
      needsSetup,
      hasEnvAdmin,
      adminEmailHint: hasEnvAdmin ? getEnvAdminEmail() : undefined,
    });
  });

  app.post('/api/auth/setup', async (req: Request, res: Response) => {
    if (!checkAuthRateLimit(req, res)) return;

    const name = sanitizeText(req.body?.name, 80);
    const email = normalizeEmail(sanitizeText(req.body?.email, 120));
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (!email.includes('@') || !email.includes('.')) {
      res.status(400).json({ error: 'Please enter a valid work email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    if (isSupabaseConfigured()) {
      try {
        const result = await sbSetupAdmin({ name, email, password });
        if (result.token) setSessionCookie(res, result.token);
        res.status(201).json(result);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to create admin account.';
        if (message === 'ALREADY_CONFIGURED') {
          res.status(409).json({ error: 'Admin account is already configured. Please sign in.' });
          return;
        }
        res.status(500).json({ error: message });
        return;
      }
    }

    const state = loadStore();
    if (getEnvAdminPasscode().length > 0 || state.users.length > 0) {
      res.status(409).json({ error: 'Admin account is already configured. Please sign in.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const userRecord = {
      id: crypto.randomUUID(),
      name,
      email,
      role: 'admin' as const,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: new Date().toISOString(),
    };
    state.users.push(userRecord);
    appendActivity(state, {
      actorName: name,
      action: 'created admin workspace',
      target: 'Gavalter AI',
      category: 'auth',
    });
    appendAudit(state, {
      actorId: userRecord.id,
      actorName: name,
      actorRole: 'admin',
      action: 'admin_setup',
      entityType: 'user',
      entityId: userRecord.id,
      details: `Initial admin account claimed for ${email}`,
    });
    saveStore(state);

    const publicUser = toPublicUser(userRecord);
    const token = signToken(publicUser, state.securityPolicy?.sessionTimeoutMinutes || 60 * 24 * 7);
    setSessionCookie(res, token, state.securityPolicy?.sessionTimeoutMinutes || 60 * 24 * 7);
    res.status(201).json({ token, user: publicUser });
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    if (!checkAuthRateLimit(req, res)) return;

    const email = normalizeEmail(sanitizeText(req.body?.email, 120));
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      res.status(400).json({ error: 'Enter both email and password.' });
      return;
    }

    const lockoutKey = `${req.ip || 'ip'}:${email}`;
    const lock = checkLoginLockout(lockoutKey);
    if (lock.locked) {
      res.setHeader('Retry-After', String(lock.retryAfterSec || 60));
      res.status(429).json({
        error: `Account temporarily locked after repeated failed attempts. Retry in ${Math.ceil((lock.retryAfterSec || 60) / 60)} minute(s).`,
      });
      return;
    }

    if (isSupabaseConfigured()) {
      try {
        const result = await sbLogin(email, password);
        if (!result) {
          recordFailedLogin(lockoutKey);
          res.status(401).json({ error: 'Incorrect email or password.' });
          return;
        }
        clearFailedLogins(lockoutKey);
        if (result.token) setSessionCookie(res, result.token);
        res.json(result);
        return;
      } catch {
        res.status(503).json({ error: 'Authentication service temporarily unavailable.' });
        return;
      }
    }

    const state = loadStore();
    const ttlMinutes = state.securityPolicy?.sessionTimeoutMinutes || 60 * 24 * 7;
    const envPasscode = getEnvAdminPasscode();
    if (envPasscode.length > 0 && timingSafeEqualString(email, getEnvAdminEmail())) {
      if (timingSafeEqualString(password, envPasscode)) {
        clearFailedLogins(lockoutKey);
        const publicUser = {
          id: 'env-admin',
          name: 'Workspace Owner',
          email: getEnvAdminEmail(),
          role: 'admin' as const,
          createdAt: new Date().toISOString(),
        };
        const token = signToken(publicUser, ttlMinutes);
        setSessionCookie(res, token, ttlMinutes);
        appendAudit(state, {
          actorId: publicUser.id,
          actorName: publicUser.name,
          actorRole: 'admin',
          action: 'login',
          entityType: 'session',
          entityId: publicUser.id,
          details: 'Signed in via configured admin credentials',
        });
        saveStore(state);
        res.json({ token, user: publicUser });
        return;
      }
    }

    const found = state.users.find((u) => normalizeEmail(u.email) === email);
    if (!found || !verifyPassword(password, found.passwordHash, found.passwordSalt)) {
      const outcome = recordFailedLogin(lockoutKey);
      res.status(outcome.locked ? 429 : 401).json({
        error: outcome.locked
          ? 'Too many failed login attempts. Account locked for 15 minutes.'
          : 'Incorrect email or password.',
      });
      return;
    }

    clearFailedLogins(lockoutKey);
    const publicUser = toPublicUser(found);
    const token = signToken(publicUser, ttlMinutes);
    setSessionCookie(res, token, ttlMinutes);
    appendAudit(state, {
      actorId: publicUser.id,
      actorName: publicUser.name,
      actorRole: publicUser.role,
      action: 'login',
      entityType: 'session',
      entityId: publicUser.id,
      details: 'Signed in',
    });
    saveStore(state);
    res.json({ token, user: publicUser });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Enter both your current and new password.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Choose a new password different from your current one.' });
      return;
    }

    if (isSupabaseConfigured()) {
      const result = await sbChangePassword(req.user.id, req.user.email, currentPassword, newPassword, req.user.role);
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Could not update password.' });
        return;
      }
      clearFailedLoginsForEmail(req.user.email);
      res.json({ ok: true });
      return;
    }

    if (req.user.id === 'env-admin') {
      res.status(400).json({
        error: 'This owner login is managed via the ADMIN_PASSCODE environment secret. Update it in your hosting/server secrets.',
      });
      return;
    }

    const state = loadStore();
    const user = state.users.find((u) => u.id === req.user!.id);
    if (!user || !verifyPassword(currentPassword, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const { hash, salt } = hashPassword(newPassword);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    clearFailedLoginsForEmail(user.email);
    appendAudit(state, {
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'password_changed',
      entityType: 'user',
      entityId: user.id,
      details: `Updated password for ${user.email}`,
    });
    saveStore(state);
    res.json({ ok: true });
  });

  app.post('/api/team/:id/reset-password', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const targetId = sanitizeText(req.params.id, 120);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }
    if (targetId === 'env-admin') {
      res.status(400).json({
        error: 'Environment owner passcode must be updated via the ADMIN_PASSCODE secret.',
      });
      return;
    }

    if (isSupabaseConfigured() && req.user) {
      const result = await sbAdminResetPassword(targetId, newPassword, req.user);
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Could not reset password.' });
        return;
      }
      if (result.targetEmail) clearFailedLoginsForEmail(result.targetEmail);
      res.json({ ok: true });
      return;
    }

    const state = loadStore();
    const target = state.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }
    const { hash, salt } = hashPassword(newPassword);
    target.passwordHash = hash;
    target.passwordSalt = salt;
    clearFailedLoginsForEmail(target.email);
    appendAudit(state, {
      actorId: req.user!.id,
      actorName: req.user!.name,
      actorRole: req.user!.role,
      action: 'password_reset',
      entityType: 'user',
      entityId: target.id,
      details: `Reset password for ${target.email}`,
    });
    saveStore(state);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    revokeToken(req.accessToken);
    clearSessionCookie(res);
    if (isSupabaseConfigured() && req.user) {
      await sbAppendAudit({
        actorId: req.user.id,
        actorRole: req.user.role,
        action: 'logout',
        entityType: 'session',
        entityId: req.user.id,
        details: 'Signed out',
      });
      res.json({ ok: true });
      return;
    }
    const state = loadStore();
    if (req.user) {
      appendAudit(state, {
        actorId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: 'logout',
        entityType: 'session',
        entityId: req.user.id,
        details: 'Signed out',
      });
      saveStore(state);
    }
    res.json({ ok: true });
  });

  // Overview summary
  app.get('/api/overview', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        const [leads, products, activity, orders] = await Promise.all([
          sbListLeads(),
          sbListProducts(),
          sbRecentActivity(),
          sbOrdersTotals(),
        ]);
        res.json(buildOverviewFromData(leads, products, activity, orders.ordersCount, orders.totalSalesUgx));
        return;
      } catch {
        res.status(500).json({ error: 'Could not load overview from Supabase.' });
        return;
      }
    }
    const state = loadStore();
    res.json(
      buildOverviewFromData(state.leads, state.products, state.activities, state.ordersCount, state.totalSalesUgx)
    );
  });

  // Leads CRUD
  app.get('/api/leads', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        const leads = await sbListLeads();
        res.json({ leads });
        return;
      } catch {
        res.status(500).json({ error: 'Could not load leads from Supabase.' });
        return;
      }
    }
    const state = loadStore();
    const sorted = [...state.leads].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    res.json({ leads: sorted });
  });

  app.post('/api/leads', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const companyName = sanitizeText(req.body?.companyName, 140);
    const contactName = sanitizeText(req.body?.contactName, 100);
    if (!companyName && !contactName) {
      res.status(400).json({ error: 'Please provide a company name or contact name.' });
      return;
    }

    const input = {
      companyName: companyName || contactName,
      contactName,
      phone: sanitizeText(req.body?.phone, 40),
      email: sanitizeText(req.body?.email, 120),
      location: sanitizeText(req.body?.location, 100),
      industry: sanitizeText(req.body?.industry, 80),
      source: sanitizeText(req.body?.source, 60) || 'Manual entry',
      stage: sanitizeStage(req.body?.stage),
      productInterest: sanitizeText(req.body?.productInterest, 120) || 'Handheld Inkjet Batch Printer',
      estimatedValueUgx: sanitizeNumber(req.body?.estimatedValueUgx),
      nextFollowUpAt: sanitizeDateString(req.body?.nextFollowUpAt),
      notes: sanitizeText(req.body?.notes, 2000),
    };

    if (isSupabaseConfigured() && req.user) {
      try {
        const lead = await sbCreateLead(input, req.user);
        res.status(201).json({ lead });
        return;
      } catch {
        res.status(500).json({ error: 'Could not create lead in Supabase.' });
        return;
      }
    }

    const state = loadStore();
    const now = new Date().toISOString();
    const lead: Lead = {
      id: crypto.randomUUID(),
      ...input,
      logs: [],
      createdBy: req.user?.name || 'User',
      createdAt: now,
      updatedAt: now,
    };

    state.leads.unshift(lead);
    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: 'added lead',
      target: lead.companyName,
      category: 'lead',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'lead_created',
      entityType: 'lead',
      entityId: lead.id,
      details: `Created ${lead.companyName} (${STAGE_LABELS[lead.stage]})`,
    });
    saveStore(state);
    res.status(201).json({ lead });
  });

  app.post('/api/leads/import', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const rows = req.body?.rows;
    const skipDuplicates = req.body?.skipDuplicates !== false;
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'No CSV rows provided for import.' });
      return;
    }
    if (rows.length > 500) {
      res.status(400).json({ error: 'Please import up to 500 rows at a time.' });
      return;
    }

    const normalizedRows = (rows as CsvImportLeadInput[]).map((raw) => ({
      companyName: sanitizeText(raw?.companyName, 140),
      contactName: sanitizeText(raw?.contactName, 100),
      phone: sanitizeText(raw?.phone, 40),
      email: sanitizeText(raw?.email, 120),
      location: sanitizeText(raw?.location, 100),
      industry: sanitizeText(raw?.industry, 80),
      source: sanitizeText(raw?.source, 60) || 'CSV import',
      stage: sanitizeStage(raw?.stage),
      productInterest: sanitizeText(raw?.productInterest, 120) || 'Handheld Inkjet Batch Printer',
      estimatedValueUgx: sanitizeNumber(raw?.estimatedValueUgx),
      nextFollowUpAt: sanitizeDateString(raw?.nextFollowUpAt),
      notes: sanitizeText(raw?.notes, 2000),
    }));

    if (isSupabaseConfigured() && req.user) {
      try {
        const result = await sbImportLeads(normalizedRows, skipDuplicates, req.user);
        res.json(result);
        return;
      } catch {
        res.status(500).json({ error: 'Could not import leads into Supabase.' });
        return;
      }
    }

    const state = loadStore();
    const existingPhones = new Set(state.leads.map((l) => normalizePhone(l.phone)).filter((p) => p.length >= 7));
    const existingEmails = new Set(state.leads.map((l) => normalizeEmail(l.email)).filter((e) => e.includes('@')));
    const existingPairs = new Set(
      state.leads
        .filter((l) => l.companyName.trim())
        .map((l) => `${l.companyName.trim().toLowerCase()}|${l.contactName.trim().toLowerCase()}`)
    );

    let importedCount = 0;
    let skippedDuplicates = 0;
    let skippedEmpty = 0;
    const now = new Date().toISOString();

    for (const r of normalizedRows) {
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

      const lead: Lead = {
        id: crypto.randomUUID(),
        companyName: r.companyName || r.contactName,
        contactName: r.contactName,
        phone: r.phone,
        email: r.email,
        location: r.location,
        industry: r.industry,
        source: r.source,
        stage: r.stage,
        productInterest: r.productInterest,
        estimatedValueUgx: r.estimatedValueUgx,
        nextFollowUpAt: r.nextFollowUpAt,
        notes: r.notes,
        logs: [],
        createdBy: req.user?.name || 'User',
        createdAt: now,
        updatedAt: now,
      };

      state.leads.unshift(lead);
      if (normPhone.length >= 7) existingPhones.add(normPhone);
      if (normEmail.includes('@')) existingEmails.add(normEmail);
      existingPairs.add(pairKey);
      importedCount += 1;
    }

    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: `imported ${importedCount} leads`,
      target: 'CSV Upload',
      category: 'import',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'csv_import',
      entityType: 'lead',
      entityId: 'batch',
      details: `Imported ${importedCount}, skipped ${skippedDuplicates} duplicates, ${skippedEmpty} empty`,
    });
    saveStore(state);
    res.json({ importedCount, skippedDuplicates, skippedEmpty });
  });

  app.get('/api/leads/duplicates', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      try {
        const leads = await sbListLeads();
        res.json(computeDuplicateGroups(leads));
        return;
      } catch {
        res.status(500).json({ error: 'Could not scan duplicates in Supabase.' });
        return;
      }
    }
    const state = loadStore();
    res.json(computeDuplicateGroups(state.leads));
  });

  app.post('/api/leads/deduplicate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured() && req.user) {
      try {
        const leads = await sbListLeads();
        const preview = computeDuplicateGroups(leads);
        if (preview.duplicateCount === 0) {
          res.json({ mergedGroups: 0, removedCount: 0 });
          return;
        }
        const result = await sbDeduplicateLeads(
          preview.pairs.map((p) => ({ keepId: p.keepId, removeIds: p.removeIds })),
          req.user
        );
        res.json(result);
        return;
      } catch {
        res.status(500).json({ error: 'Could not merge duplicates in Supabase.' });
        return;
      }
    }

    const state = loadStore();
    const preview = computeDuplicateGroups(state.leads);
    if (preview.duplicateCount === 0) {
      res.json({ mergedGroups: 0, removedCount: 0 });
      return;
    }

    const removedIds = new Set<string>();
    const byId = new Map(state.leads.map((l) => [l.id, l]));

    for (const pair of preview.pairs) {
      const keep = byId.get(pair.keepId);
      if (!keep) continue;
      for (const remId of pair.removeIds) {
        const rem = byId.get(remId);
        if (!rem) continue;
        if (!keep.phone && rem.phone) keep.phone = rem.phone;
        if (!keep.email && rem.email) keep.email = rem.email;
        if (!keep.location && rem.location) keep.location = rem.location;
        if (!keep.industry && rem.industry) keep.industry = rem.industry;
        if (!keep.estimatedValueUgx && rem.estimatedValueUgx) keep.estimatedValueUgx = rem.estimatedValueUgx;
        if (!keep.nextFollowUpAt && rem.nextFollowUpAt) keep.nextFollowUpAt = rem.nextFollowUpAt;
        if (rem.notes && !keep.notes.includes(rem.notes)) {
          keep.notes = keep.notes ? `${keep.notes}\n\nMerged note: ${rem.notes}` : rem.notes;
        }
        if (rem.logs.length > 0) {
          keep.logs = [...keep.logs, ...rem.logs].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
        }
        keep.updatedAt = new Date().toISOString();
        removedIds.add(remId);
      }
    }

    state.leads = state.leads.filter((l) => !removedIds.has(l.id));
    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: `removed ${removedIds.size} duplicate${removedIds.size === 1 ? '' : 's'}`,
      target: `${preview.groups} merged group${preview.groups === 1 ? '' : 's'}`,
      category: 'lead',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'leads_deduplicated',
      entityType: 'lead',
      entityId: 'batch',
      details: `Merged ${preview.groups} groups and removed ${removedIds.size} duplicate leads`,
    });
    saveStore(state);
    res.json({ mergedGroups: preview.groups, removedCount: removedIds.size });
  });

  app.patch('/api/leads/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = sanitizeText(req.params.id, 80);
    const patch: Partial<{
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
    }> = {};
    if (req.body?.companyName !== undefined) patch.companyName = sanitizeText(req.body.companyName, 140);
    if (req.body?.contactName !== undefined) patch.contactName = sanitizeText(req.body.contactName, 100);
    if (req.body?.phone !== undefined) patch.phone = sanitizeText(req.body.phone, 40);
    if (req.body?.email !== undefined) patch.email = sanitizeText(req.body.email, 120);
    if (req.body?.location !== undefined) patch.location = sanitizeText(req.body.location, 100);
    if (req.body?.industry !== undefined) patch.industry = sanitizeText(req.body.industry, 80);
    if (req.body?.source !== undefined) patch.source = sanitizeText(req.body.source, 60);
    if (req.body?.stage !== undefined) patch.stage = sanitizeStage(req.body.stage);
    if (req.body?.productInterest !== undefined) patch.productInterest = sanitizeText(req.body.productInterest, 120);
    if (req.body?.estimatedValueUgx !== undefined) patch.estimatedValueUgx = sanitizeNumber(req.body.estimatedValueUgx);
    if (req.body?.nextFollowUpAt !== undefined) patch.nextFollowUpAt = sanitizeDateString(req.body.nextFollowUpAt);
    if (req.body?.notes !== undefined) patch.notes = sanitizeText(req.body.notes, 2000);

    if (isSupabaseConfigured() && req.user) {
      try {
        const updated = await sbUpdateLead(id, patch, req.user);
        if (!updated) {
          res.status(404).json({ error: 'Lead not found.' });
          return;
        }
        res.json({ lead: updated });
        return;
      } catch {
        res.status(500).json({ error: 'Could not update lead in Supabase.' });
        return;
      }
    }

    const state = loadStore();
    const lead = state.leads.find((l) => l.id === id);
    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }

    const prevStage = lead.stage;
    if (patch.companyName) lead.companyName = patch.companyName;
    if (patch.contactName !== undefined) lead.contactName = patch.contactName;
    if (patch.phone !== undefined) lead.phone = patch.phone;
    if (patch.email !== undefined) lead.email = patch.email;
    if (patch.location !== undefined) lead.location = patch.location;
    if (patch.industry !== undefined) lead.industry = patch.industry;
    if (patch.source) lead.source = patch.source;
    if (patch.stage !== undefined) lead.stage = patch.stage;
    if (patch.productInterest !== undefined) lead.productInterest = patch.productInterest;
    if (patch.estimatedValueUgx !== undefined) lead.estimatedValueUgx = patch.estimatedValueUgx;
    if (patch.nextFollowUpAt !== undefined) lead.nextFollowUpAt = patch.nextFollowUpAt;
    if (patch.notes !== undefined) lead.notes = patch.notes;
    lead.updatedAt = new Date().toISOString();

    if (prevStage !== lead.stage) {
      appendActivity(state, {
        actorName: req.user?.name || 'User',
        action: `moved stage to ${STAGE_LABELS[lead.stage]}`,
        target: lead.companyName,
        category: 'lead',
      });
    }
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'lead_updated',
      entityType: 'lead',
      entityId: lead.id,
      details: prevStage !== lead.stage
        ? `Moved ${lead.companyName} from ${STAGE_LABELS[prevStage]} to ${STAGE_LABELS[lead.stage]}`
        : `Updated ${lead.companyName}`,
    });
    saveStore(state);
    res.json({ lead });
  });

  app.delete('/api/leads/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const id = sanitizeText(req.params.id, 80);
    if (isSupabaseConfigured() && req.user) {
      try {
        const deleted = await sbDeleteLead(id, req.user);
        if (!deleted) {
          res.status(404).json({ error: 'Lead not found.' });
          return;
        }
        res.json({ ok: true });
        return;
      } catch {
        res.status(500).json({ error: 'Could not delete lead in Supabase.' });
        return;
      }
    }

    const state = loadStore();
    const idx = state.leads.findIndex((l) => l.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const [removed] = state.leads.splice(idx, 1);
    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: 'removed lead',
      target: removed!.companyName,
      category: 'lead',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'lead_deleted',
      entityType: 'lead',
      entityId: id,
      details: `Deleted ${removed!.companyName}`,
    });
    saveStore(state);
    res.json({ ok: true });
  });

  app.post('/api/leads/:id/logs', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = sanitizeText(req.params.id, 80);
    const rawType = sanitizeText(req.body?.type, 24).toLowerCase();
    const type: LogType = (VALID_LOG_TYPES as string[]).includes(rawType) ? (rawType as LogType) : 'note';
    const summary = sanitizeText(req.body?.summary, 1000);
    if (!summary) {
      res.status(400).json({ error: 'Please enter a short summary.' });
      return;
    }
    const dueDate = sanitizeDateString(req.body?.dueDate);

    if (isSupabaseConfigured() && req.user) {
      try {
        const updated = await sbAddLeadLog(id, { type, summary, dueDate }, req.user);
        if (!updated) {
          res.status(404).json({ error: 'Lead not found.' });
          return;
        }
        res.status(201).json({ lead: updated });
        return;
      } catch {
        res.status(500).json({ error: 'Could not save log entry in Supabase.' });
        return;
      }
    }

    const state = loadStore();
    const lead = state.leads.find((l) => l.id === id);
    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const entry = {
      id: crypto.randomUUID(),
      type,
      summary,
      dueDate,
      completed: type !== 'followup',
      createdBy: req.user?.name || 'User',
      createdAt: new Date().toISOString(),
    };
    lead.logs.unshift(entry);
    if (type === 'followup' && dueDate) {
      lead.nextFollowUpAt = dueDate;
    }
    lead.updatedAt = new Date().toISOString();

    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: type === 'followup' ? 'scheduled follow-up' : `logged ${type}`,
      target: lead.companyName,
      category: 'lead',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'lead_log_added',
      entityType: 'lead',
      entityId: lead.id,
      details: `Added ${type} entry for ${lead.companyName}`,
    });
    saveStore(state);
    res.status(201).json({ lead, log: entry });
  });

  app.patch('/api/leads/:id/logs/:logId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const leadId = sanitizeText(req.params.id, 80);
    const logId = sanitizeText(req.params.logId, 80);
    const completed = Boolean(req.body?.completed);

    if (isSupabaseConfigured() && req.user) {
      try {
        const updated = await sbToggleFollowUp(leadId, logId, completed, req.user);
        if (!updated) {
          res.status(404).json({ error: 'Lead or follow-up not found.' });
          return;
        }
        res.json({ lead: updated });
        return;
      } catch {
        res.status(500).json({ error: 'Could not update follow-up in Supabase.' });
        return;
      }
    }

    const state = loadStore();
    const lead = state.leads.find((l) => l.id === leadId);
    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const log = lead.logs.find((entry) => entry.id === logId);
    if (!log) {
      res.status(404).json({ error: 'Log entry not found.' });
      return;
    }
    log.completed = completed;
    lead.updatedAt = new Date().toISOString();
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'followup_toggled',
      entityType: 'lead',
      entityId: lead.id,
      details: `Marked follow-up ${log.completed ? 'done' : 'open'} for ${lead.companyName}`,
    });
    saveStore(state);
    res.json({ lead });
  });

  // Editable product pricing
  app.patch('/api/products/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const id = sanitizeText(req.params.id, 80);
    const patch: Partial<{
      unitPriceUgx: number;
      supplierCostUgx: number;
      deliveryCostUgx: number;
      supplierName: string;
      supplierVerification: SupplierVerificationStatus;
      notes: string;
    }> = {};
    if (req.body?.unitPriceUgx !== undefined) patch.unitPriceUgx = sanitizeNumber(req.body.unitPriceUgx);
    if (req.body?.supplierCostUgx !== undefined) patch.supplierCostUgx = sanitizeNumber(req.body.supplierCostUgx);
    if (req.body?.deliveryCostUgx !== undefined) patch.deliveryCostUgx = sanitizeNumber(req.body.deliveryCostUgx);
    if (req.body?.supplierName !== undefined) patch.supplierName = sanitizeText(req.body.supplierName, 120);
    if (req.body?.notes !== undefined) patch.notes = sanitizeText(req.body.notes, 1000);
    if (req.body?.supplierVerification !== undefined) {
      const v = sanitizeText(req.body.supplierVerification, 32).toLowerCase();
      if ((VALID_VERIFICATION as string[]).includes(v)) {
        patch.supplierVerification = v as SupplierVerificationStatus;
      }
    }

    if (isSupabaseConfigured() && req.user) {
      try {
        const product = await sbUpdateProduct(id, patch, req.user);
        if (!product) {
          res.status(404).json({ error: 'Product not found.' });
          return;
        }
        res.json({ product });
        return;
      } catch {
        res.status(500).json({ error: 'Could not update product pricing in Supabase.' });
        return;
      }
    }

    const state = loadStore();
    const product = state.products.find((p) => p.id === id);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (patch.unitPriceUgx !== undefined) product.unitPriceUgx = patch.unitPriceUgx;
    if (patch.supplierCostUgx !== undefined) product.supplierCostUgx = patch.supplierCostUgx;
    if (patch.deliveryCostUgx !== undefined) product.deliveryCostUgx = patch.deliveryCostUgx;
    if (patch.supplierName !== undefined) product.supplierName = patch.supplierName;
    if (patch.notes !== undefined) product.notes = patch.notes;
    if (patch.supplierVerification !== undefined) product.supplierVerification = patch.supplierVerification;
    if (req.body?.stockQty !== undefined) product.stockQty = sanitizeNumber(req.body.stockQty);
    if (req.body?.lowStockThreshold !== undefined) product.lowStockThreshold = sanitizeNumber(req.body.lowStockThreshold);
    product.updatedAt = new Date().toISOString();
    appendActivity(state, {
      actorName: req.user?.name || 'User',
      action: 'updated pricing',
      target: product.name,
      category: 'product',
    });
    appendAudit(state, {
      actorId: req.user?.id || 'unknown',
      actorName: req.user?.name || 'User',
      actorRole: req.user?.role || 'sales',
      action: 'product_updated',
      entityType: 'product',
      entityId: product.id,
      details: `Updated price/costs for ${product.name} (UGX ${product.unitPriceUgx.toLocaleString()})`,
    });
    saveStore(state);
    res.json({ product });
  });

  // --- Phase 2 Foundation: Read-only Server-Side AI Service ---
  app.get('/api/ai/status', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      geminiConfigured: isGeminiConfigured(),
      supabaseConfigured: isSupabaseConfigured(),
      storageMode: isSupabaseConfigured() ? 'supabase_rls' : 'local_workspace',
      model: AI_MODEL,
      readOnly: true,
    });
  });

  app.post('/api/ai/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.accessToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rate = checkAiRateLimit(req.user.id);
    if (!rate.allowed) {
      if (rate.retryAfterSec) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
      }
      res.status(429).json({ error: rate.reason || 'Rate limit exceeded.' });
      return;
    }

    try {
      const result = await runAuthorizedAiChat({
        message: req.body?.message,
        contextPage: req.body?.contextPage,
        history: req.body?.history,
        user: req.user,
        accessToken: req.accessToken,
      });

      // Audit every AI query without storing prompt secrets or raw tokens
      if (isSupabaseConfigured()) {
        await sbAppendAudit({
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'ai_query',
          entityType: 'ai',
          entityId: result.mode,
          details: `AI ${result.mode} query (${result.meta.latencyMs}ms)`,
        });
      } else {
        const state = loadStore();
        appendAudit(state, {
          actorId: req.user.id,
          actorName: req.user.name,
          actorRole: req.user.role,
          action: 'ai_query',
          entityType: 'ai',
          entityId: result.mode,
          details: `AI ${result.mode} query (${result.meta.latencyMs}ms)`,
        });
        saveStore(state);
      }

      res.json(result);
    } catch (err) {
      const rawStatus =
        err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
      const message =
        status === 400
          ? err instanceof Error
            ? err.message
            : 'Invalid AI request.'
          : status === 403
            ? 'Gemini API rejected the request. Check GEMINI_API_KEY in Settings → Secrets.'
            : status === 429
              ? 'AI quota or rate limit reached. Please retry shortly.'
              : status === 503
                ? 'AI service is not configured yet.'
                : 'Unable to complete AI request right now.';
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/intelligence', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.accessToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rate = checkAiRateLimit(req.user.id);
    if (!rate.allowed) {
      if (rate.retryAfterSec) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
      }
      res.status(429).json({ error: rate.reason || 'Rate limit exceeded.' });
      return;
    }

    const capability = sanitizeText(req.body?.capability, 48);
    const channel = sanitizeText(req.body?.channel, 48);
    const targetLeadName = sanitizeText(req.body?.targetLeadName, 140);
    const customPrompt = sanitizeText(req.body?.customPrompt, 1000);

    try {
      const result = await runIntelligenceCapability({
        capability,
        channel: channel || undefined,
        targetLeadName: targetLeadName || undefined,
        customPrompt: customPrompt || undefined,
        user: req.user,
        accessToken: req.accessToken,
      });

      if (isSupabaseConfigured()) {
        await sbAppendAudit({
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'ai_intelligence',
          entityType: 'ai',
          entityId: result.capability,
          details: `AI ${result.capability} (${result.meta.latencyMs}ms)`,
        });
      } else {
        const state = loadStore();
        appendAudit(state, {
          actorId: req.user.id,
          actorName: req.user.name,
          actorRole: req.user.role,
          action: 'ai_intelligence',
          entityType: 'ai',
          entityId: result.capability,
          details: `AI ${result.capability} (${result.meta.latencyMs}ms)`,
        });
        saveStore(state);
      }

      res.json(result);
    } catch (err) {
      const rawStatus =
        err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
      const message =
        status === 400
          ? err instanceof Error
            ? err.message
            : 'Invalid intelligence request.'
          : status === 403
            ? 'Gemini API rejected the request. Check GEMINI_API_KEY in Settings → Secrets.'
            : status === 429
              ? 'AI quota or rate limit reached. Please retry shortly.'
              : status === 503
                ? 'AI service is not configured yet.'
                : 'Unable to complete intelligence request right now.';
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/test-connection', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user || !req.accessToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rate = checkAiRateLimit(`test:${req.user.id}`);
    if (!rate.allowed) {
      res.status(429).json({ error: rate.reason || 'Rate limit exceeded.' });
      return;
    }

    const authCheck = {
      name: 'auth',
      ok: true,
      latencyMs: 0,
      detail: `Verified ${req.user.role} user (${isSupabaseConfigured() ? 'supabase_jwt' : 'local_hmac'}).`,
    };

    const sbStarted = Date.now();
    const sbProbe = await probeSupabaseConnection();
    const supabaseCheck = {
      name: 'supabase',
      ok: Boolean(sbProbe.configured && sbProbe.reachable && sbProbe.schemaReady),
      latencyMs: Date.now() - sbStarted,
      detail: sbProbe.detail || 'Connected to Supabase API and verified products table exists.',
    };

    const authorizedDataCheck = isSupabaseConfigured()
      ? { name: 'authorizedData', ...(await sbTestUserScopedAccess(req.accessToken, req.user)) }
      : (() => {
          const started = Date.now();
          const state = loadStore();
          return {
            name: 'authorizedData',
            ok: true,
            latencyMs: Date.now() - started,
            detail: `Local workspace read succeeded (products=${state.products.length}, leads=${state.leads.length}); Supabase RLS test is pending a valid *.supabase.co URL.`,
          };
        })();

    const geminiCheck = await testGeminiAvailability();

    const report: AiConnectionTestReport = {
      overallOk: authCheck.ok && supabaseCheck.ok && authorizedDataCheck.ok && geminiCheck.ok,
      testedAt: new Date().toISOString(),
      checks: {
        auth: authCheck,
        supabase: supabaseCheck,
        authorizedData: authorizedDataCheck,
        gemini: geminiCheck,
      },
    };

    res.json(report);
  });

  // --- Final Phase: Products CRUD, Orders, Approvals, Analytics, Team, Audit, Settings, AI Quotes ---
  registerFinalPhaseRoutes(app);

  // --- Complete Business OS: Customers, Suppliers, Procurement, Expenses/P&L, Warranty, Traceability, Sheets ---
  registerOsRoutes(app);

  // Mount Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    // Vite 8 middlewareMode still injects /@vite/client with a hardcoded port 24678 WebSocket
    // even when hmr: false and ws: false. Strip only the connect() call while preserving
    // updateStyle, removeStyle, createHotContext, injectQuery, and ErrorOverlay.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in preview */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return; /* HMR disabled in preview */'
          );
        res.type('application/javascript').setHeader('Cache-Control', 'no-store').send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      if (fs.existsSync(path.join(distDir, 'index.html'))) {
        res.sendFile(path.join(distDir, 'index.html'));
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gavalter AI server running on http://localhost:${PORT} (storage: ${isSupabaseConfigured() ? 'supabase' : 'local'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Gavalter AI server:', err);
  process.exit(1);
});
