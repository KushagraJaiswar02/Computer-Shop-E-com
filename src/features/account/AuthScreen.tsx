import React, { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { Check, Cpu, ShieldCheck, Sparkles } from 'lucide-react';
import { brandConfig } from '../../config/brand';
import { accountConfig } from '../../config/account';
import { useAuth } from './useAuth';
import { ApiError } from '../../services/api';
import {
  errorMessage,
  FieldErrors,
  getPasswordStrength,
  safeReturnTo,
  validateLogin,
  validateRegistration,
} from '../../services/account/validation';
import {
  AccountError,
  AccountField,
  AccountSkeleton,
  buttonClass,
  FormMessage,
  linkClass,
} from './AccountUi';

// Add future Google/phone OTP button components through this slot; no providers are implemented here.
export const AuthProviderButtons: React.FC<{ children?: React.ReactNode }> = ({ children }) =>
  children ? (
    <div aria-label="Other sign-in options" className="mt-5 space-y-2 border-t border-border pt-4 dark:border-border">
      {children}
    </div>
  ) : null;

export const AuthScreen: React.FC<{
  register?: boolean;
  mobile?: boolean;
  providerButtons?: React.ReactNode;
}> = ({ register = false, mobile = false, providerButtons }) => {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));

  const [values, setValues] = useState({
    name: '',
    email: typeof location.state?.email === 'string' ? location.state.email : '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState('');
  // Shown only when the server asks for an administrator's one-time code.
  const [needsCode, setNeedsCode] = useState(false), [code, setCode] = useState('');

  const set = (key: keyof typeof values, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: '' }));
    setError('');
  };

  const strength = useMemo(
    () => (register ? getPasswordStrength(values.password) : null),
    [register, values.password]
  );

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const read = (name: string) => String(fields.get(name) ?? '');
    const submitted = {
      name: read('name'),
      email: read('email'),
      password: read('password'),
      confirmPassword: read('confirmPassword'),
    };
    setValues(submitted);
    const next = register
      ? validateRegistration(submitted, submitted.confirmPassword)
      : validateLogin(submitted);
    setErrors(next);
    setError('');

    const first = Object.keys(next)[0];
    if (first) {
      requestAnimationFrame(() => {
        (form.elements.namedItem(first) as HTMLInputElement | null)?.focus();
      });
      return;
    }

    try {
      if (register) {
        await auth.register(submitted);
        setValues({ name: '', email: submitted.email, password: '', confirmPassword: '' });
        navigate('/login?returnTo=' + encodeURIComponent(returnTo), {
          replace: true,
          state: { registered: true, email: submitted.email },
        });
      } else {
        await auth.login({ email: submitted.email, password: submitted.password, ...(needsCode && { code: code.trim() }) });
      }
    } catch (failure) {
      if (failure instanceof ApiError && (failure.data as { mfa?: boolean } | undefined)?.mfa) {
        setNeedsCode(true);
        setError(failure.message);
      } else setError(errorMessage(failure));
    }
  };

  if (!auth.initializing && auth.user && !auth.busy) {
    const confirmFirst = location.state?.registered && !auth.user.emailVerified;
    return <Navigate to={confirmFirst ? '/verify-email?returnTo=' + encodeURIComponent(returnTo) : returnTo} replace />;
  }

  const otherPath = `${register ? '/login' : '/register'}?returnTo=${encodeURIComponent(returnTo)}`;
  const heroImage = register ? '/brand/hero-shop.webp' : '/brand/hero-gaming.webp';

  if (auth.initializing) {
    return (
      <div className={mobile ? 'account-ui m-page m-auth' : 'account-ui shop-container py-10 max-w-4xl mx-auto'}>
        <AccountSkeleton label="Checking your account session" />
      </div>
    );
  }

  if (auth.error) {
    return (
      <div className={mobile ? 'account-ui m-page m-auth' : 'account-ui shop-container py-10 max-w-4xl mx-auto'}>
        <AccountError message={auth.error} retry={auth.refresh} />
      </div>
    );
  }

  const formContent = (
    <div className={mobile ? 'm-auth-card' : 'p-6 sm:p-8 lg:p-10 flex flex-col justify-center bg-surface dark:bg-surface'}>
      <Link to="/" className={`shop-logo mb-6 ${mobile ? '' : 'md:hidden'}`}>
        <img src={brandConfig.logoPath} alt={brandConfig.logoAlt} width={38} height={38} />
        <span>
          <strong>{brandConfig.shopName}</strong>
          <small>{brandConfig.tagline}</small>
        </span>
      </Link>

      <div className="mb-6">
        <h1 className="text-2xl sm:text-[1.65rem] font-bold text-main dark:text-main tracking-tight">
          {register ? 'Create an account' : 'Sign in'}
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-muted dark:text-muted">
          {register
            ? 'Save your account details and keep your catalog activity together.'
            : 'Access your orders, saved hardware, and account details.'}
        </p>
      </div>

      <div className="space-y-2 mb-4">
        {!register && location.state?.passwordChanged && (
          <FormMessage success="Password changed. Sign in again." />
        )}
        {!register && location.state?.registered && (
          <FormMessage success="Account created. Sign in, then enter the code we emailed you." />
        )}
        {auth.notice && <FormMessage error={auth.notice} />}
      </div>

      <form noValidate onSubmit={submit} className="space-y-4">
        {register && (
          <AccountField
            label="Full name"
            name="name"
            autoComplete="name"
            placeholder="e.g. Aarav Mehta"
            required
            value={values.name}
            onChange={(value) => set('name', value)}
            error={errors.name}
          />
        )}

        <AccountField
          label="Email address"
          name="email"
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoComplete="email"
          placeholder="you@example.com"
          required
          value={values.email}
          onChange={(value) => set('email', value)}
          error={errors.email}
        />

        <div>
          <AccountField
            label="Password"
            name="password"
            type="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            placeholder={register ? `At least ${accountConfig.PASSWORD_MIN_LENGTH} characters` : 'Enter your password'}
            required
            value={values.password}
            onChange={(value) => set('password', value)}
            error={errors.password}
          />

          {register && (
            <div className="mt-2 space-y-1.5">
              {strength && strength.score > 0 && (
                <div className="space-y-1">
                  <div className="grid grid-cols-4 gap-1" aria-hidden="true">
                    {[1, 2, 3, 4].map((seg) => (
                      <span
                        key={seg}
                        className={`h-1 rounded-full ${
                          seg <= strength.score ? strength.barClass : 'bg-border dark:bg-border'
                        }`}
                      />
                    ))}
                  </div>
                  <p className={`text-[11px] font-medium ${strength.textClass}`}>{strength.label}</p>
                </div>
              )}
              <p className="text-[11px] text-muted">
                Use {accountConfig.PASSWORD_MIN_LENGTH} to 128 characters.
              </p>
            </div>
          )}
        </div>

        {register && (
          <AccountField
            label="Confirm password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="Re-enter your password"
            required
            value={values.confirmPassword}
            onChange={(value) => set('confirmPassword', value)}
            error={errors.confirmPassword}
          />
        )}

        {needsCode && !register && (
          <AccountField
            label="Verification code"
            name="code"
            autoComplete="one-time-code"
            placeholder="6-digit code or recovery code"
            required
            value={code}
            onChange={(value) => { setCode(value); setError(''); }}
          />
        )}

        {!register && (
          <p className="text-right text-xs"><Link to="/forgot-password" className={linkClass}>Forgot password?</Link></p>
        )}

        <FormMessage error={error} />

        <button
          type="submit"
          disabled={auth.busy}
          className={`${buttonClass} w-full h-11 text-sm font-bold shadow-sm`}
        >
          {auth.busy ? (
            <span className="inline-flex items-center gap-2">
              <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
              <span>{register ? 'Creating account…' : 'Signing in…'}</span>
            </span>
          ) : register ? (
            'Create account'
          ) : (
            'Sign in'
          )}
        </button>
      </form>

      <AuthProviderButtons>{providerButtons}</AuthProviderButtons>

      <p className="mt-5 text-xs sm:text-sm text-muted dark:text-muted text-center sm:text-left">
        {register ? 'Already have an account? ' : 'New to Shridhi Computech? '}
        <Link to={otherPath} className={linkClass}>
          {register ? 'Sign in' : 'Create account'}
        </Link>
      </p>
    </div>
  );

  if (mobile) {
    return <div className="account-ui m-page m-auth">{formContent}</div>;
  }

  return (
    <div className="account-ui min-h-[calc(100vh-12rem)] bg-surface-soft/70 dark:bg-background py-8 sm:py-12 flex items-center">
      <div className="shop-container">
        <div className="mx-auto max-w-5xl rounded-3xl border border-border/90 dark:border-border bg-surface dark:bg-surface shadow-md overflow-hidden grid grid-cols-1 md:grid-cols-12">
          {/* Left Branding & Hardware Showcase Panel */}
          <div className="hidden md:flex md:col-span-5 lg:col-span-6 relative flex-col justify-between p-8 lg:p-10 bg-inverse text-inverse-ink overflow-hidden">
            <img
              src={heroImage}
              alt="PC hardware and gaming setup"
              className="absolute inset-0 w-full h-full object-cover opacity-50"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(165deg, rgba(14,15,18,0.88) 0%, rgba(14,15,18,0.58) 50%, rgba(14,15,18,0.95) 100%)',
              }}
              aria-hidden="true"
            />

            <div className="relative z-10">
              <Link to="/" className="inline-flex items-center gap-2.5">
                <img
                  src={brandConfig.logoPath}
                  alt={brandConfig.logoAlt}
                  width={40}
                  height={40}
                  className="rounded-lg bg-white p-1 h-10 w-auto object-contain"
                />
                <span>
                  <strong className="block text-lg font-bold tracking-tight text-white">
                    {brandConfig.shopName}
                  </strong>
                  <small className="block text-[11px] text-inverse-muted">
                    {brandConfig.tagline}
                  </small>
                </span>
              </Link>
            </div>

            <div className="relative z-10 space-y-5 mt-12">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/20 border border-primary/40 text-xs font-semibold text-primary">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{register ? 'Join Shridhi Computech' : 'Welcome back'}</span>
              </span>

              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-white leading-tight">
                Your next upgrade starts here.
              </h2>

              <p className="text-xs lg:text-sm text-inverse-muted leading-relaxed max-w-sm">
                Explore GPUs, processors, laptops, and custom components with transparent pricing and warranty-backed parts.
              </p>

              <ul className="space-y-2 pt-2 text-xs text-inverse-ink/90">
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Track orders and delivery updates in one place</span>
                </li>
                <li className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Save hardware builds, wishlists, and spec comparisons</span>
                </li>
                <li className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Protected account sessions and password security</span>
                </li>
              </ul>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="md:col-span-7 lg:col-span-6">{formContent}</div>
        </div>
      </div>
    </div>
  );
};
