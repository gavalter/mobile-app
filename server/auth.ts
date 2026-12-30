import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AuthUser, PermissionKey, UserRole } from '../src/types.ts';
import { loadStore, type StoredUser } from './store.ts';
import { isSupabaseConfigured, sbMfaStatus, sbVerifyToken } from './supabase.ts';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32);
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const MFA_PENDING_TTL_MS = 1000 * 60 * 5; // 5 minutes
const ENCRYPTED_MFA_PREFIX = 'enc:v1:';
const revokedSessionTokens = new Map<string, number>();
const consumedMfaPendingTokens = new Map<string, number>();

function getMfaEncryptionKey(): Buffer {
  const raw = process.env.MFA_ENCRYPTION_KEY?.trim() || '';
  const key =
    /^[a-f0-9]{64}$/i.test(raw)
      ? Buffer.from(raw, 'hex')
      : Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error('MFA_ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64.');
  }
  return key;
}

export function isEncryptedMfaSecret(value: string): boolean {
  return value.startsWith(ENCRYPTED_MFA_PREFIX);
}

export function encryptMfaSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getMfaEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTED_MFA_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptMfaSecret(value: string): string {
  if (!isEncryptedMfaSecret(value)) return value;
  const [ivPart, tagPart, dataPart] = value.slice(ENCRYPTED_MFA_PREFIX.length).split('.');
  if (!ivPart || !tagPart || !dataPart) throw new Error('Stored MFA secret is malformed.');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getMfaEncryptionKey(),
    Buffer.from(ivPart, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataPart, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function migrateLegacyMfaSecrets(users: StoredUser[]): boolean {
  const needsMigration = users.some(
    (user) =>
      (user.mfaSecret && !isEncryptedMfaSecret(user.mfaSecret)) ||
      (user.mfaPendingSecret && !isEncryptedMfaSecret(user.mfaPendingSecret))
  );
  if (!needsMigration) return false;
  for (const user of users) {
    if (user.mfaSecret && !isEncryptedMfaSecret(user.mfaSecret)) {
      user.mfaSecret = encryptMfaSecret(user.mfaSecret);
    }
    if (user.mfaPendingSecret && !isEncryptedMfaSecret(user.mfaPendingSecret)) {
      user.mfaPendingSecret = encryptMfaSecret(user.mfaPendingSecret);
    }
  }
  return true;
}

export function isAdminRole(role?: UserRole): boolean {
  return role === 'admin' || role === 'super_admin';
}

export function isSuperAdminRole(role?: UserRole): boolean {
  return role === 'super_admin';
}

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<PermissionKey>> = {
  super_admin: new Set<PermissionKey>([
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
  admin: new Set<PermissionKey>([
    'leads:write',
    'leads:delete',
    'orders:quote',
    'orders:confirm_payment',
    'products:write',
    'finance:manage',
    'approvals:decide',
    'team:manage',
    'integrations:manage',
    'audit:read',
  ]),
  sales: new Set<PermissionKey>(['leads:write', 'orders:quote']),
};

export function hasPermission(role: UserRole | undefined, key: PermissionKey): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.has(key) ?? false;
}

// --- RFC 6238 TOTP (Authenticator App 2FA) ---
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i]!;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]!);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(secret: string, email: string, issuer = 'Gavalter AI'): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpCode(secret: string, timeStepOffset = 0, timestampMs = Date.now()): string {
  const key = base32Decode(secret);
  const counter = Math.floor(timestampMs / 1000 / 30) + timeStepOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code =
    (((hmac[offset]! & 0x7f) << 24) |
      ((hmac[offset + 1]! & 0xff) << 16) |
      ((hmac[offset + 2]! & 0xff) << 8) |
      (hmac[offset + 3]! & 0xff)) %
    1_000_000;
  return String(code).padStart(6, '0');
}

export function verifyTotpToken(secret: string, token: string, window = 1): boolean {
  const cleaned = token.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned) || !secret) return false;
  for (let offset = -window; offset <= window; offset++) {
    const candidate = computeTotpCode(secret, offset);
    if (timingSafeEqualString(candidate, cleaned)) {
      return true;
    }
  }
  return false;
}

const mfaAttempts = new Map<string, { count: number; resetAt: number }>();
const MFA_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

export function checkMfaAttempt(req: Request): boolean {
  const key = `${req.ip || req.socket.remoteAddress || 'unknown'}:${req.body?.mfaToken || 'enroll'}`;
  const now = Date.now();
  const attempt = mfaAttempts.get(key);
  if (mfaAttempts.size > 10000) {
    for (const [attemptKey, entry] of mfaAttempts) {
      if (entry.resetAt <= now) mfaAttempts.delete(attemptKey);
    }
  }
  if (!attempt || attempt.resetAt <= now) {
    mfaAttempts.set(key, { count: 1, resetAt: now + MFA_ATTEMPT_WINDOW_MS });
    return true;
  }
  if (attempt.count >= 5) return false;
  attempt.count += 1;
  return true;
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export function hashRecoveryCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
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
  kind?: 'session' | 'mfa_pending';
}

export function signToken(user: AuthUser): string {
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
    kind: 'session',
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function signMfaPendingToken(user: AuthUser): string {
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    exp: Date.now() + MFA_PENDING_TTL_MS,
    kind: 'mfa_pending',
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningKey())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

function decodeSignedToken(token: string, expectedKind: 'session' | 'mfa_pending'): AuthUser | null {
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
    const kind = payload.kind || 'session';
    if (kind !== expectedKind) return null;
    const validRole = payload.role === 'super_admin' || payload.role === 'admin' || payload.role === 'sales';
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

export function verifyToken(token: string): AuthUser | null {
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const revokedUntil = revokedSessionTokens.get(hash);
  if (revokedUntil && revokedUntil > Date.now()) return null;
  if (revokedUntil) revokedSessionTokens.delete(hash);
  return decodeSignedToken(token, 'session');
}

export function revokeSessionToken(token: string): void {
  revokedSessionTokens.set(
    crypto.createHash('sha256').update(token).digest('hex'),
    Date.now() + TOKEN_TTL_MS
  );
  if (revokedSessionTokens.size > 1000) {
    const now = Date.now();
    for (const [hash, expiresAt] of revokedSessionTokens) {
      if (expiresAt <= now) revokedSessionTokens.delete(hash);
    }
  }
}

export function verifyMfaPendingToken(token: string): AuthUser | null {
  return decodeSignedToken(token, 'mfa_pending');
}

export function consumeMfaPendingToken(token: string): boolean {
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const consumedUntil = consumedMfaPendingTokens.get(hash);
  if (consumedUntil && consumedUntil > Date.now()) return false;
  if (consumedUntil) consumedMfaPendingTokens.delete(hash);
  consumedMfaPendingTokens.set(hash, Date.now() + MFA_PENDING_TTL_MS);
  if (consumedMfaPendingTokens.size > 1000) {
    for (const [key, expiresAt] of consumedMfaPendingTokens) {
      if (expiresAt <= Date.now()) consumedMfaPendingTokens.delete(key);
    }
  }
  return true;
}

export function toPublicUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    mfaEnabled: Boolean(user.mfaEnabled),
    createdAt: user.createdAt,
  };
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  accessToken?: string;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();

  if (isSupabaseConfigured()) {
    try {
      const sbUser = await sbVerifyToken(token);
      if (sbUser) {
        const canEnrollMfa = [
          '/api/auth/mfa/status',
          '/api/auth/mfa/enroll',
          '/api/auth/mfa/verify-enroll',
          '/api/auth/mfa/disable',
          '/api/auth/logout',
          '/api/security/policy',
        ].includes(req.path);
        if (isAdminRole(sbUser.role) && !canEnrollMfa) {
          const mfa = await sbMfaStatus(sbUser.id);
          if (!mfa.enabled) {
            res.status(403).json({
              error: 'Set up authenticator-app two-factor authentication before using the workspace.',
              code: 'mfa_setup_required',
            });
            return;
          }
        }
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
  const storedUser = loadStore().users.find((candidate) => candidate.id === user.id);
  const canEnrollMfa = [
    '/api/auth/mfa/status',
    '/api/auth/mfa/enroll',
    '/api/auth/mfa/verify-enroll',
    '/api/auth/mfa/disable',
    '/api/auth/logout',
    '/api/security/policy',
  ].includes(req.path);
  if (
    storedUser &&
    isAdminRole(user.role) &&
    loadStore().securityPolicy.requireMfaForSuperAdmin &&
    !storedUser.mfaEnabled &&
    !canEnrollMfa
  ) {
    res.status(403).json({
      error: 'Set up authenticator-app two-factor authentication before using the workspace.',
      code: 'mfa_setup_required',
    });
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

export function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isSuperAdminRole(req.user.role)) {
    res.status(403).json({ error: 'Super Admin permission is required for this action.' });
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
