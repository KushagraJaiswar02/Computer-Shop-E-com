import { brandConfig } from '../../config/brand';
import React, { useState } from 'react';
import { Link, Navigate, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from './useAuth';
import { errorMessage, FieldErrors, safeReturnTo, validateLogin, validateRegistration } from '../../services/account/validation';
import { AccountError, AccountField, AccountSkeleton, buttonClass, FormMessage, linkClass, panelClass } from './AccountUi';

// Add future Google/phone OTP button components through this slot; no providers are implemented here.
export const AuthProviderButtons: React.FC<{ children?: React.ReactNode }> = ({ children }) => children ? <div aria-label="Other sign-in options" className="mt-5 space-y-2 border-t border-border pt-4 dark:border-border">{children}</div> : null;

export const AuthScreen: React.FC<{ register?: boolean; mobile?:boolean; providerButtons?: React.ReactNode }> = ({ register = false, mobile=false, providerButtons }) => {
  const auth = useAuth();
  const navigate = useNavigate(), location = useLocation();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const [values, setValues] = useState({ name: '', email: '', password: '', confirmPassword: '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState('');
  const set = (key: keyof typeof values, value: string) => { setValues(current => ({ ...current, [key]: value })); setErrors(current => ({ ...current, [key]: '' })); setError(''); };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form=event.currentTarget;
    const fields=new FormData(form);
    const read=(name:string)=>String(fields.get(name)??'');
    const submitted={name:read('name'),email:read('email'),password:read('password'),confirmPassword:read('confirmPassword')};
    setValues(submitted);
    const next = register ? validateRegistration(submitted, submitted.confirmPassword) : validateLogin(submitted);
    setErrors(next); setError('');
    const first=Object.keys(next)[0];
    if (first) {
      requestAnimationFrame(()=>{(form.elements.namedItem(first) as HTMLInputElement|null)?.focus();});
      return;
    }
    try {
      if (register) {
        await auth.register(submitted);
        setValues({ name: '', email: submitted.email, password: '', confirmPassword: '' });
        navigate('/login?returnTo=' + encodeURIComponent(returnTo), { replace: true, state: { registered: true } });
      } else await auth.login(submitted);
    }
    catch (failure) { setError(errorMessage(failure)); }
  };
  if (!auth.initializing && auth.user && !auth.busy) return <Navigate to={returnTo} replace />;
  const otherPath = `${register ? '/login' : '/register'}?returnTo=${encodeURIComponent(returnTo)}`;

  return <div className={mobile ? 'account-ui m-page m-auth' : 'account-ui shop-container py-8 sm:py-12'}>
    {auth.initializing ? <AccountSkeleton label="Checking your account session" /> : auth.error ? <AccountError message={auth.error} retry={auth.refresh} /> : <div className={mobile ? 'm-auth-card' : `${panelClass} auth-panel mx-auto max-w-lg`}>
      <Link to="/" className="shop-logo mb-6"><img src={brandConfig.logoPath} alt={brandConfig.logoAlt} width={40} height={40} /><span><strong>{brandConfig.shopName}</strong><small>{brandConfig.tagline}</small></span></Link>
      <h1 className="text-2xl font-bold text-main dark:text-main">{register ? 'Create an account' : 'Sign in'}</h1>
      <p className="mt-2 text-sm text-muted dark:text-muted">{register ? 'Save your account details and keep your catalog activity together.' : 'Access your saved account activity.'}</p>
      {!register && location.state?.passwordChanged && <FormMessage success="Password changed. Sign in again." />}
      {!register && location.state?.registered && <FormMessage success="Account created. Sign in to continue." />}
      {auth.notice && <FormMessage error={auth.notice} />}
      <form noValidate onSubmit={submit} className="space-y-4">
        {register && <AccountField label="Full name" name="name" autoComplete="name" required value={values.name} onChange={value => set('name', value)} error={errors.name} />}
        <AccountField label="Email address" name="email" type="email" inputMode="email" autoCapitalize="none" autoComplete="email" placeholder={mobile ? 'Email address' : undefined} required value={values.email} onChange={value => set('email', value)} error={errors.email} />
        <AccountField label="Password" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} placeholder={mobile ? 'Password' : undefined} required value={values.password} onChange={value => set('password', value)} error={errors.password} />
        {register && <AccountField label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" required value={values.confirmPassword} onChange={value => set('confirmPassword', value)} error={errors.confirmPassword} />}
        <FormMessage error={error} />
        <button type="submit" disabled={auth.busy} className={`${buttonClass} w-full`}>{auth.busy ? (register ? 'Creating account…' : 'Signing in…') : (register ? 'Create account' : 'Sign in')}</button>
      </form>
      <AuthProviderButtons>{providerButtons}</AuthProviderButtons>
      <p className="mt-4 text-sm text-muted dark:text-muted">{register ? 'Already have an account? ' : 'New here? '}<Link to={otherPath} className={linkClass}>{register ? 'Sign in' : 'Create account'}</Link></p>
    </div>}
  </div>;
};
