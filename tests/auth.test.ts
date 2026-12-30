import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeTotpCode,
  consumeMfaPendingToken,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  isEncryptedMfaSecret,
  migrateLegacyMfaSecrets,
  revokeSessionToken,
  signMfaPendingToken,
  signToken,
  verifyMfaPendingToken,
  verifyToken,
  verifyTotpToken,
} from '../server/auth.ts';

process.env.MFA_ENCRYPTION_KEY = '9c'.repeat(32);

test('RFC 6238 TOTP codes verify within the configured time window', () => {
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(computeTotpCode(rfcSecret, 0, 59_000), '287082');
  const secret = generateTotpSecret();
  const code = computeTotpCode(secret);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpToken(secret, code), true);
  assert.equal(verifyTotpToken(secret, '000000'), code === '000000');
  assert.equal(verifyTotpToken(secret, 'not-a-code'), false);
});

test('local sessions can be revoked and MFA pending tokens are single-use', () => {
  const user = {
    id: 'auth-test',
    name: 'Auth Test',
    email: 'auth@example.com',
    role: 'super_admin' as const,
    createdAt: new Date().toISOString(),
  };
  const session = signToken(user);
  assert.ok(verifyToken(session));
  revokeSessionToken(session);
  assert.equal(verifyToken(session), null);

  const pending = signMfaPendingToken(user);
  assert.ok(verifyMfaPendingToken(pending));
  assert.equal(consumeMfaPendingToken(pending), true);
  assert.equal(consumeMfaPendingToken(pending), false);
});

test('MFA secrets are authenticated-encrypted and tampering is rejected', () => {
  const secret = generateTotpSecret();
  const ciphertext = encryptMfaSecret(secret);
  assert.notEqual(ciphertext, secret);
  assert.equal(isEncryptedMfaSecret(ciphertext), true);
  assert.equal(decryptMfaSecret(ciphertext), secret);
  assert.throws(() => decryptMfaSecret(`${ciphertext.slice(0, -1)}A`));
});

test('legacy MFA secrets can be upgraded without changing their value', () => {
  const secret = generateTotpSecret();
  const users = [{
    id: 'test-user',
    name: 'Test User',
    email: 'test@example.com',
    role: 'super_admin' as const,
    passwordHash: '',
    passwordSalt: '',
    mfaSecret: secret,
    mfaPendingSecret: secret,
    createdAt: '',
  }];
  assert.equal(migrateLegacyMfaSecrets(users), true);
  assert.equal(isEncryptedMfaSecret(users[0]!.mfaSecret!), true);
  assert.equal(decryptMfaSecret(users[0]!.mfaSecret!), secret);
  assert.equal(decryptMfaSecret(users[0]!.mfaPendingSecret!), secret);
  assert.equal(migrateLegacyMfaSecrets(users), false);
});

test('recovery codes are random and stored as one-way hashes', () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(new Set(codes).size, 8);
  assert.ok(codes.every((code) => /^[A-F0-9]{4}-[A-F0-9]{4}$/.test(code)));
  assert.notEqual(hashRecoveryCode(codes[0]!), codes[0]);
});
