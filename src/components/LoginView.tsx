import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { Capacitor } from '@capacitor/core';
import { Eye, EyeOff, ArrowRight, ShieldCheck, Server } from 'lucide-react';
import { api, getApiBaseUrl, saveApiBaseUrl, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginViewProps {
  needsSetup: boolean;
  adminEmailHint?: string;
  startupError?: string | null;
  onAuthenticated: (user: AuthUser, mfaSetupRequired?: boolean) => void;
}

export function LoginView({ needsSetup, adminEmailHint, startupError, onAuthenticated }: LoginViewProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState(adminEmailHint || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [apiBaseUrl, setApiBaseUrl] = useState(getApiBaseUrl());
  const isNativeApp = Capacitor.isNativePlatform();

  const saveServerAddress = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      saveApiBaseUrl(apiBaseUrl);
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enter a valid API server address.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsSetup) {
      if (password.length < 8) {
        setError('Use at least 8 characters for your admin password.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mfaToken) {
        const verified = await api.mfaChallenge(mfaToken, mfaCode.trim());
        if (!verified.token || !verified.user || typeof verified.user.id !== 'string') {
          throw new Error('The API returned an incomplete MFA response. Sign in again.');
        }
        setAuthToken(verified.token);
        onAuthenticated(verified.user);
        return;
      }
      const result = needsSetup
        ? await api.setupAdmin({ name: name.trim(), email: email.trim(), password })
        : await api.login({ email: email.trim(), password });
      if (!result.user || typeof result.user.id !== 'string') {
        throw new Error('The API returned an incomplete sign-in response. Try again or contact the administrator.');
      }
      if (result.mfaRequired && result.mfaToken) {
        setMfaToken(result.mfaToken);
        setMfaCode('');
        return;
      }
      if (!result.token) {
        throw new Error('The API did not return a valid sign-in session. Try again.');
      }
      setAuthToken(result.token);
      onAuthenticated(result.user, result.mfaSetupRequired);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0D12] px-4 py-6 sm:px-8 sm:py-10 flex items-center justify-center">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
        className="grid w-full max-w-5xl grid-cols-1 items-stretch overflow-hidden rounded-[1.75rem] border border-[#1E283A] bg-[#111620] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.85)] lg:grid-cols-12"
      >
        {/* Visual Editorial Panel */}
        <div className="relative hidden overflow-hidden bg-[#07090E] lg:col-span-6 lg:block">
          {!imgFailed ? (
            <img
              src="/src/assets/images/login_industrial_bg_1798561676672.jpg"
              alt="Modern small-scale manufacturing and packaging floor"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover opacity-55"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-[#0D1422] via-[#11192A] to-[#07090E]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#07090E]/95 via-[#0A0F1A]/65 to-[#07090E]/35" />
          <div className="absolute inset-0 flex flex-col justify-between p-10 text-[#F3EDE0]">
            <div className="flex items-center gap-3">
              <BrandMark className="h-10 w-10" />
              <span className="font-display text-lg font-bold tracking-tight">Gavalter AI</span>
            </div>

            <div className="max-w-md space-y-4">
              <p className="font-mono text-[11px] uppercase tracking-widest text-[#B88B58]">
                Industrial Operating System
              </p>
              <h1 className="font-display text-3xl font-bold leading-tight text-[#F3EDE0]">
                Intelligence &amp; CRM for Uganda manufacturers.
              </h1>
              <p className="text-sm leading-relaxed text-[#9AA5B8]">
                Track leads, follow-ups, real-data AI briefings, and editable pricing for coding, sealing, filling, and packaging supplies — starting with the handheld batch printer.
              </p>
              <div className="flex items-center gap-3 pt-2 text-xs text-[#6D7A90]">
                <span>GAVALTER Industrial Supplies</span>
                <span aria-hidden="true">·</span>
                <span>Kampala, Uganda</span>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Form Panel */}
        <div className="flex flex-col justify-between p-7 sm:p-10 lg:col-span-6 lg:p-12">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 lg:hidden">
              <BrandMark className="h-9 w-9" />
              <span className="font-display text-base font-bold text-[#F3EDE0]">Gavalter AI</span>
            </div>
            <div className="ml-auto">
              <PWAInstallButton />
            </div>
          </div>

          <div className="my-8 max-w-md w-full mx-auto lg:mx-0">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F3EDE0]">
              {mfaToken
                ? 'Two-factor verification'
                : needsSetup
                  ? 'Set up owner account'
                  : 'Sign in to workspace'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#9AA5B8]">
              {mfaToken
                ? 'Enter the 6-digit code from your authenticator app or a single-use recovery code.'
                : needsSetup
                  ? 'Create the first Super Admin login for Gavalter AI. Once saved, setup locks automatically.'
                  : 'Enter your work email and password to access your GAVALTER operating system.'}
            </p>

            {isNativeApp && (
              <form onSubmit={saveServerAddress} className="mt-5 space-y-2 rounded-xl border border-[#1E283A] bg-[#0A0D12] p-3">
                <label htmlFor="api-server-url" className="flex items-center gap-2 text-xs font-semibold text-[#C7D0DE]">
                  <Server className="h-4 w-4 text-[#2E8BFF]" />
                  Business API HTTPS address
                </label>
                <input
                  id="api-server-url"
                  type="url"
                  required
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  placeholder="https://api.your-domain.com"
                  className="w-full rounded-lg border border-[#1E283A] bg-[#111620] px-3 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[40px] w-full rounded-lg border border-[#233046] bg-[#161D2B] px-3 text-xs font-semibold text-[#F3EDE0] hover:border-[#2E8BFF]/60"
                >
                  Save API address
                </button>
              </form>
            )}

            {(error || startupError) && (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-[#B88B58]/50 bg-[#1B1712] px-4 py-3 text-sm font-medium text-[#E7C9A4]"
              >
                {error || startupError}
              </div>
            )}

            {mfaToken ? (
              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="mfa-code" className="block text-xs font-semibold text-[#C7D0DE]">
                    Authenticator or recovery code
                  </label>
                  <input
                    id="mfa-code"
                    type="text"
                    required
                    autoFocus
                    autoComplete="one-time-code"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="6-digit code or XXXX-XXXX"
                    className="mt-1.5 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-4 py-3 font-mono text-base tracking-widest text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || !mfaCode.trim()}
                  className="inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#2E8BFF] px-5 py-3 text-sm font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF] disabled:opacity-60"
                >
                  <span>{submitting ? 'Verifying...' : 'Verify & sign in'}</span>
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMfaToken(null);
                    setMfaCode('');
                    setError(null);
                  }}
                  className="w-full py-2 text-xs font-medium text-[#9AA5B8] hover:text-[#F3EDE0]"
                >
                  Back to password login
                </button>
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {needsSetup && (
                <div>
                  <label htmlFor="setup-name" className="block text-xs font-semibold text-[#C7D0DE]">
                    Full name
                  </label>
                  <input
                    id="setup-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Samuel Okello"
                    className="mt-1.5 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-4 py-3 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-[#C7D0DE]">
                  Work email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gavalter.ug"
                  className="mt-1.5 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-4 py-3 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-semibold text-[#C7D0DE]">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={needsSetup ? 8 : 1}
                    autoComplete={needsSetup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={needsSetup ? 'Minimum 8 characters' : 'Enter your password'}
                    className="w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] py-3 pl-4 pr-12 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#9AA5B8] hover:bg-[#161D2B]"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {needsSetup && (
                <div>
                  <label htmlFor="setup-confirm" className="block text-xs font-semibold text-[#C7D0DE]">
                    Confirm password
                  </label>
                  <input
                    id="setup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="mt-1.5 w-full rounded-xl border border-[#1E283A] bg-[#0A0D12] px-4 py-3 text-sm text-[#F3EDE0] placeholder:text-[#5C6980] focus:border-[#2E8BFF] focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#2E8BFF] px-5 py-3 text-sm font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E8BFF]"
              >
                <span>
                  {submitting
                    ? needsSetup
                      ? 'Creating admin...'
                      : 'Signing in...'
                    : needsSetup
                      ? 'Create admin & enter'
                      : 'Sign in'}
                </span>
                {!submitting && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#6D7A90]">
            <ShieldCheck className="h-4 w-4 text-[#2E8BFF] shrink-0" />
            <span>
              Privileged keys remain strictly server-side; credentials are never stored in browser storage.
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
