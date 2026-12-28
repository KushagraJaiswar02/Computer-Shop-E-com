import React, { useEffect, useState } from 'react';
import { api, resetCsrf } from '../../services/api';
import { AccountError } from '../../features/account/AccountUi';

type Setup = { secret: string; uri: string };

/** Production requires a one-time code for administrators. Until it is set up, only this screen is shown. */
export const AdminMfaGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<'checking' | 'ready' | 'setup'>('checking');
  const [setup, setSetup] = useState<Setup>(), [codes, setCodes] = useState<string[]>();
  const [value, setValue] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const check = () => {
    setError('');
    api<{ enabled: boolean; required: boolean }>('/api/auth/mfa')
      .then(result => setState(result.required && !result.enabled ? 'setup' : 'ready'))
      .catch(() => setError('Could not check two-step verification.'));
  };
  useEffect(check, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      if (!setup) setSetup(await api<Setup>('/api/auth/mfa/setup', 'POST', { password: value }));
      else {
        const result = await api<{ recoveryCodes: string[]; csrfToken: string }>('/api/auth/mfa/enable', 'POST', { code: value.trim() });
        resetCsrf(result.csrfToken);
        setCodes(result.recoveryCodes);
      }
      setValue('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Setup failed. Try again.');
    } finally { setBusy(false); }
  }

  if (state === 'ready') return <>{children}</>;
  if (state === 'checking') return error ? <AccountError message={error} retry={check} /> : <p className="p-8">Loading…</p>;
  return <main className="admin-app"><section className="mx-auto max-w-lg space-y-4 p-8">
    <h1 className="text-xl font-bold">Set up two-step verification</h1>
    {codes ? <>
      <p>Save these recovery codes somewhere safe. Each works once if you lose your phone. They are not shown again.</p>
      <ul className="grid grid-cols-2 gap-2 font-mono">{codes.map(code => <li key={code}>{code}</li>)}</ul>
      <button type="button" className="au-button primary" onClick={() => setState('ready')}>I have saved the codes</button>
    </> : <form className="space-y-4" onSubmit={submit}>
      {setup ? <>
        <p>In an authenticator app, add an account with this key (time-based, 6 digits), then enter the code it shows.</p>
        <p className="font-mono break-all select-all">{setup.secret}</p>
        <p><a className="au-link" href={setup.uri}>Open in an authenticator app on this device</a></p>
      </> : <p>Administrator accounts need a code from an authenticator app. Confirm your password to begin.</p>}
      <label className="block">{setup ? 'Six-digit code' : 'Current password'}
        <input className="mt-1 block w-full rounded-lg border border-border bg-surface p-2"
          type={setup ? 'text' : 'password'} inputMode={setup ? 'numeric' : undefined}
          autoComplete={setup ? 'one-time-code' : 'current-password'} value={value} required
          onChange={event => setValue(event.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="au-button primary" disabled={busy}>{busy ? 'Checking…' : setup ? 'Turn on' : 'Continue'}</button>
    </form>}
  </section></main>;
};
