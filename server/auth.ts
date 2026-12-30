import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AuthUser, PermissionKey, UserRole } from '../src/types.ts';
import type { StoredUser } from './store.ts';
import { isSupabaseConfigured, sbVerifyToken } from './supabase.ts';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32);
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days default
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
export const SESSION_COOKIE_NAME = 'gavalter_session';

export function isSessionSecretConfigured(): boolean {
  const s = process.env.SESSION_SECRET?.trim() || '';
  return s.length >= 16;
}

// Per-email/IP failed login lockout tracker
const failedLogins = new Map<string, { failures: number; lockedUntil: number }>();

// Bounded revoked token SHA-256 hash store (blocks Bearer token replay after logout)
const revokedTokenHashes = new Map<string, number>();

function tokenHash(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [hash, exp] of revokedTokenHashes.entries()) {
    if (exp <= now) revokedTokenHashes.delete(hash);
  }
  if (revokedTokenHashes.size > 5000) {
    const oldest = revokedTokenHashes.keys().next().value;
    if (oldest) revokedTokenHashes.delete(oldest);
  }
}

export function revokeToken(token: string | undefined): void {
  if (!token) return;
  pruneRevokedTokens();
  let exp = Date.now() + TOKEN_TTL_MS;
  try {
    const parts = token.split('.');
    if (parts.length === 2 && parts[0]) {
      const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { exp?: number };
      if (typeof payload.exp === 'number' && payload.exp > Date.now()) {
        exp = payload.exp;
      }
    }
  } catch {
    // Keep default TTL for opaque Supabase JWTs
  }
  revokedTokenHashes.set(tokenHash(token), exp);
}

export function isTokenRevoked(token: string): boolean {
  const exp = revokedTokenHashes.get(tokenHash(token));
  if (!exp) return false;
  if (exp <= Date.now()) {
    revokedTokenHashes.delete(tokenHash(token));
    return false;
  }
  return true;
}

export function checkLoginLockout(key: string): { locked: boolean; retryAfterSec?: number } {
  const entry = failedLogins.get(key);
  if (!entry) return { locked: false };
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    failedLogins.delete(key);
  }
  return { locked: false };
}

export function recordFailedLogin(key: string): { locked: boolean; remaining: number } {
  const now = Date.now();
  const entry = failedLogins.get(key) || { failures: 0, lockedUntil: 0 };
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    entry.failures = 0;
    entry.lockedUntil = 0;
  }
  entry.failures += 1;
  if (entry.failures >= LOGIN_MAX_FAILURES) {
    entry.lockedUntil = now + LOGIN_LOCKOUT_MS;
    failedLogins.set(key, entry);
    return { locked: true, remaining: 0 };
  }
  failedLogins.set(key, entry);
  return { locked: false, remaining: LOGIN_MAX_FAILURES - entry.failures };
}

export function clearFailedLogins(key: string): void {
  failedLogins.delete(key);
}

export function clearFailedLoginsForEmail(email: string): void {
  const normalized = email.trim().toLowerCase();
  for (const key of failedLogins.keys()) {
    if (key.endsWith(`:${normalized}`)) {
      failedLogins.delete(key);
    }
  }
}

export function isAdminRole(role?: UserRole): boolean {
  return role === 'admin';
}

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<PermissionKey>> = {
  admin: new Set<PermissionKey>([
    'leads:write',
    'leads:delete',
    'orders:quote',
    'orders:confirm_payment',
    'products:write',
    'finance:manage',
    'approvals:decide',
    'team:manage',
    'security:manage',
    'integrations:manage',
    'audit:read',
  ]),
  sales: new Set<PermissionKey>(['leads:write', 'orders:quote']),
};

export function hasPermission(role: UserRole | undefined, key: PermissionKey): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.has(key) ?? false;
}

function getSigningKey(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

interface TokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  exp: number;
}

export function signToken(user: AuthUser, ttlMinutes?: number): string {
  const ttlMs =
    typeof ttlMinutes === 'number' && Number.isFinite(ttlMinutes) && ttlMinutes >= 15
      ? Math.min(ttlMinutes, 60 * 24 * 30) * 60_000
      : TOKEN_TTL_MS;
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    exp: Date.now() + ttlMs,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    const validRole = payload.role === 'admin' || payload.role === 'sales';
    if (!payload.sub || !payload.email || !payload.name || !validRole) {
      return null;
    }
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
      createdAt: '',
    };
  } catch {
    return null;
  }
}

export function toPublicUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string, ttlMinutes?: number): void {
  const maxAgeSec =
    typeof ttlMinutes === 'number' && Number.isFinite(ttlMinutes) && ttlMinutes >= 15
      ? Math.min(Math.round(ttlMinutes), 60 * 24 * 30) * 60
      : Math.round(TOKEN_TTL_MS / 1000);
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`;
  res.append('Set-Cookie', cookie);
}

export function clearSessionCookie(res: Response): void {
  const cookie = `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`;
  res.append('Set-Cookie', cookie);
}

function passesCookieCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0]!.trim().toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  accessToken?: string;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  let token = '';
  let usedCookie = false;

  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    const cookieTok = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
    if (cookieTok) {
      token = cookieTok;
      usedCookie = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  if (usedCookie && !passesCookieCsrfCheck(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }

  if (isTokenRevoked(token)) {
    res.status(401).json({ error: 'Session has been signed out. Please sign in again.' });
    return;
  }

  if (isSupabaseConfigured()) {
    try {
      const sbUser = await sbVerifyToken(token);
      if (sbUser) {
        req.user = sbUser;
        req.accessToken = token;
        next();
        return;
      }
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    } catch {
      res.status(503).json({ error: 'Could not verify session right now. Please try again.' });
      return;
    }
  }

  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.user = user;
  req.accessToken = token;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isAdminRole(req.user.role)) {
    res.status(403).json({ error: 'Admin permission is required for this action.' });
    return;
  }
  next();
}

export function requirePermission(key: PermissionKey) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!hasPermission(req.user.role, key)) {
      res.status(403).json({ error: `Permission denied (${key}).` });
      return;
    }
    next();
  };
}
