import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { accountConfig } from '../../config/account';
import { api, ApiError } from '../../services/api';
import { errorMessage, normalizeEmail, safeReturnTo } from '../../services/account/validation';
import { AccountField, buttonClass, FormMessage, linkClass, panelClass, secondaryClass } from './AccountUi';
import { useAuth } from './useAuth';

const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));

const Shell: React.FC<{ title: string; intro: React.ReactNode; children: React.ReactNode }> = ({ title, intro, children }) => (
  <div className="account-ui shop-container py-8 sm:py-12">
    <section className={`${panelClass} mx-auto max-w-lg space-y-5`}>
      <header>
        <h1 className="text-2xl font-bold text-main">{title}</h1>
        <div className="mt-1.5 text-sm text-muted">{intro}</div>
      </header>
      {children}
    </section>
  </div>
);

/** Counts down before another code can be requested. The server enforces the same wait. */
function useCooldown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return [left, setLeft] as const;
}

function useSubmit() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), lock = useRef(false);
  const run = async (work: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await work(); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { lock.current = false; setBusy(false); }
  };
  return { busy, error, setError, run };
}

const CodeField: React.FC<{ value: string; onChange(value: string): void }> = ({ value, onChange }) => (
  <AccountField label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required
    value={value} onChange={next => onChange(next.replace(/\D/g, ''))} />
);

function passwordProblem(password: string, confirm: string, min: number) {
  if (!password.trim() || password.length < min || password.length > 128) return `Use a password of ${min} to 128 characters.`;
  return password !== confirm ? 'Passwords do not match.' : '';
}

export const VerifyEmailPage: React.FC = () => {
  const auth = useAuth(), [params] = useSearchParams(), returnTo = safeReturnTo(params.get('returnTo'));
  const [code, setCode] = useState(''), [notice, setNotice] = useState('');
  const [wait, setWait] = useCooldown();
  const { busy, error, setError, run } = useSubmit();
  if (auth.user?.emailVerified) return <Navigate to={returnTo} replace />;

  const send = () => run(async () => {
    setNotice('');
    try {
      const { retryAfterSeconds } = await api<{ retryAfterSeconds?: number }>('/api/auth/verify-email/send', 'POST', {});
      setWait(retryAfterSeconds ?? 60); setNotice('A new code is on its way. It can take a minute to arrive.');
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 429) setWait(60);
      throw failure;
    }
  });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (code.length !== 6) { setError('Enter the 6-digit code from the email.'); return; }
    void run(async () => { await api('/api/auth/verify-email', 'POST', { code }); auth.refresh(); });
  };
  return (
    <Shell title="Confirm your email" intro={<>Enter the code we sent to <strong className="text-main break-all">{auth.user?.email}</strong>. You need a confirmed address to place orders, because order and refund updates go there.</>}>
      <form noValidate onSubmit={submit} className="space-y-4">
        <CodeField value={code} onChange={value => { setCode(value); setError(''); }} />
        <FormMessage error={error} success={notice} />
        <button type="submit" disabled={busy} className={`${buttonClass} w-full h-11`}><MailCheck className="h-4 w-4" aria-hidden="true" />{busy ? 'Please wait…' : 'Confirm email'}</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" disabled={busy || wait > 0} onClick={() => void send()} className={secondaryClass}>{wait > 0 ? `Send again in ${wait}s` : 'Send a new code'}</button>
        <Link to="/shop" className={linkClass}>Keep browsing</Link>
      </div>
      <p className="text-xs text-muted">Codes work for 10 minutes. Check your spam folder if nothing arrives.</p>
    </Shell>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(''), [code, setCode] = useState(''), [password, setPassword] = useState(''), [confirm, setConfirm] = useState('');
  const [wait, setWait] = useCooldown();
  const { busy, error, setError, run } = useSubmit();
  const request = () => run(async () => {
    const { retryAfterSeconds } = await api<{ retryAfterSeconds: number }>('/api/auth/forgot-password', 'POST', { email: normalizeEmail(email) });
    setWait(retryAfterSeconds); setStep('code');
  });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (step === 'email') {
      if (!validEmail(email)) { setError('Enter a valid email address.'); return; }
      void request(); return;
    }
    const problem = code.length !== 6 ? 'Enter the 6-digit code from the email.' : passwordProblem(password, confirm, accountConfig.PASSWORD_MIN_LENGTH);
    if (problem) { setError(problem); return; }
    void run(async () => {
      await api('/api/auth/reset-password', 'POST', { email: normalizeEmail(email), code, newPassword: password });
      navigate('/login', { replace: true, state: { passwordChanged: true } });
    });
  };
  return (
    <Shell title="Reset your password" intro={step === 'email' ? 'Enter the email address of your account and we will send you a code.'
      : <>If <strong className="text-main break-all">{normalizeEmail(email)}</strong> has an account, a code is on its way. It works for 10 minutes.</>}>
      <form noValidate onSubmit={submit} className="space-y-4">
        {step === 'email'
          ? <AccountField label="Email address" name="email" type="email" inputMode="email" autoCapitalize="none" autoComplete="email" required value={email} onChange={value => { setEmail(value); setError(''); }} />
          : <>
            <CodeField value={code} onChange={value => { setCode(value); setError(''); }} />
            <AccountField label="New password" name="newPassword" type="password" autoComplete="new-password" required value={password} onChange={value => { setPassword(value); setError(''); }} />
            <AccountField label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" required value={confirm} onChange={value => { setConfirm(value); setError(''); }} />
          </>}
        <FormMessage error={error} />
        <button type="submit" disabled={busy} className={`${buttonClass} w-full h-11`}>{busy ? 'Please wait…' : step === 'email' ? 'Send code' : 'Change password'}</button>
      </form>
      {step === 'code' && <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" disabled={busy || wait > 0} onClick={() => void request()} className={secondaryClass}>{wait > 0 ? `Send again in ${wait}s` : 'Send a new code'}</button>
        <button type="button" onClick={() => { setStep('email'); setCode(''); setError(''); }} className={linkClass}>Use another address</button>
      </div>}
      <p className="text-xs text-muted">Changing your password signs you out on every device. <Link to="/login" className="font-semibold text-accent hover:underline">Back to sign in</Link></p>
      <p className="text-xs text-muted">Run the shop? <Link to="/admin-recovery" className="font-semibold text-accent hover:underline">Administrator recovery</Link></p>
    </Shell>
  );
};

/** Separate from the customer reset on purpose: it also needs the administrator's second factor. */
export const AdminRecoveryPage: React.FC = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [values, setValues] = useState({ email: '', code: '', secondFactor: '', password: '', confirm: '' });
  const { busy, error, setError, run } = useSubmit();
  const field = (key: keyof typeof values) => ({ value: values[key], onChange: (value: string) => { setValues(current => ({ ...current, [key]: value })); setError(''); } });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const email = normalizeEmail(values.email);
    if (step === 'email') {
      if (!validEmail(email)) { setError('Enter a valid email address.'); return; }
      void run(async () => { await api('/api/auth/admin-recovery/start', 'POST', { email }); setStep('code'); }); return;
    }
    const secondFactor = values.secondFactor.trim().toLowerCase();
    const problem = !values.code.trim() ? 'Enter the code from the email.'
      : !/^(\d{6}|[0-9a-f]{10})$/.test(secondFactor) ? 'Enter the 6-digit code from your authenticator app, or a recovery code.'
      : passwordProblem(values.password, values.confirm, 12);
    if (problem) { setError(problem); return; }
    void run(async () => {
      await api('/api/auth/admin-recovery/complete', 'POST', { email, code: values.code.trim(), secondFactor, newPassword: values.password });
      navigate('/login?returnTo=%2Fadmin', { replace: true, state: { passwordChanged: true } });
    });
  };
  return (
    <Shell title="Administrator recovery" intro={step === 'email' ? 'For shop administrators only. You need access to your email and your authenticator app or a saved recovery code.'
      : 'If that address belongs to an administrator, a code is on its way. It works for 15 minutes.'}>
      <form noValidate onSubmit={submit} className="space-y-4">
        {step === 'email'
          ? <AccountField label="Administrator email" name="email" type="email" inputMode="email" autoCapitalize="none" autoComplete="email" required {...field('email')} />
          : <>
            <AccountField label="Code from the email" name="code" autoComplete="one-time-code" autoCapitalize="characters" placeholder="XXXX-XXXX-XXXX" maxLength={20} required {...field('code')} />
            <AccountField label="Authenticator or recovery code" name="secondFactor" autoComplete="off" maxLength={10} required {...field('secondFactor')} />
            <AccountField label="New password" name="newPassword" type="password" autoComplete="new-password" placeholder="At least 12 characters" required {...field('password')} />
            <AccountField label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" required {...field('confirm')} />
          </>}
        <FormMessage error={error} />
        <button type="submit" disabled={busy} className={`${buttonClass} w-full h-11`}>{busy ? 'Please wait…' : step === 'email' ? 'Send code' : 'Change password'}</button>
      </form>
      <p className="text-xs text-muted">Lost your email or authenticator as well? The person who runs the server can restore access. <Link to="/login" className="font-semibold text-accent hover:underline">Back to sign in</Link></p>
    </Shell>
  );
};
