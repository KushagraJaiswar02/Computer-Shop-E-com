import { AccountError } from '../../features/account/AccountUi';
import React, { useEffect, useRef, useState } from 'react';
import { Link, Outlet, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/account/useAuth';
import { NotFoundPage } from '../NotFoundPage';
import './admin.css';
import { AdminMfaGate } from './AdminMfaGate';
const TIMEOUT = 15 * 60 * 1000;
export const AdminGuard: React.FC = () => {
  const location = useLocation();
  const { user, canAccessAdmin, initializing, logout, error: sessionError, refresh } = useAuth();
  const [expired, setExpired] = useState(false), [warning, setWarning] = useState(false), [error, setError] = useState('');
  const resetRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!canAccessAdmin) return;
    let warningTimer: ReturnType<typeof setTimeout>, expiryTimer: ReturnType<typeof setTimeout>;
    let warned = false;
    const reset = () => { clearTimeout(warningTimer); clearTimeout(expiryTimer); warned = false; setWarning(false); warningTimer = setTimeout(() => { warned = true; setWarning(true); }, TIMEOUT - 60000); expiryTimer = setTimeout(() => { setExpired(true); if (user) void logout().catch(() => setError('Could not end your account session. Please sign out before continuing.')); }, TIMEOUT); };
    resetRef.current = reset;
    // Once the warning appears, require the explicit Stay signed in action.
    const activity = () => { if (!warned) reset(); };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    events.forEach(event => window.addEventListener(event, activity, { passive: true })); reset();
    return () => { clearTimeout(warningTimer); clearTimeout(expiryTimer); events.forEach(event => window.removeEventListener(event, activity)); };
  }, [canAccessAdmin, user?.id]);
  if (expired) return <main className="admin-app p-8"><h1>Admin session timed out</h1><p className="my-4">Please sign in again to continue.</p>{error && <p role="alert">{error}</p>}<Link className="au-link" to="/login?returnTo=%2Fadmin">Sign in</Link></main>;
  if (initializing) return <p className="p-8">Loading…</p>;
  if (sessionError) return <AccountError message={sessionError} retry={refresh} />;
  if (!user) return <Navigate replace to={'/login?returnTo=' + encodeURIComponent(location.pathname + location.search)} />;
  if (!canAccessAdmin) return <NotFoundPage />;
  return <><AdminMfaGate><Outlet /></AdminMfaGate>{warning && <div className="admin-app"><section className="au-session-warning" role="alert"><h2>Your session ends in 1 minute</h2><p>Stay signed in to continue working.</p><button type="button" className="au-button primary" onClick={() => resetRef.current()}>Stay signed in</button></section></div>}</>;
};
