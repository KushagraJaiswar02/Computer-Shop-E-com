import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useBaseStore } from '../../context/StoreContext';
import { accountServices } from '../../services/account';
import type { AccountServices, AccountUser, LoginInput, PasswordInput, RegisterInput } from '../../services/account/contracts';
import { errorMessage } from '../../services/account/validation';
import { readDatabase, setRecordOwner } from '../../services/account/mockStorage';
import { api, ApiError, NetworkError, resetCsrf } from '../../services/api';
import { accountConfig } from '../../config/account';
import { applyAccountBasket } from './accountBasketBridge';

interface AuthContextValue {
  user: AccountUser | null; initializing: boolean; busy: boolean; error: string; notice: string; basketError: string;
  canAccessAdmin: boolean;
  services: AccountServices; refresh(): void;
  login(input: LoginInput): Promise<void>; register(input: RegisterInput): Promise<void>;
  logout(): Promise<void>; changePassword(input: PasswordInput): Promise<void>;
  updateProfile(name: string): Promise<void>;
}
const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode; services?: AccountServices }> = ({ children, services = accountServices }) => {
  const store = useBaseStore(), latest = useRef(store);
  latest.current = store;
  const location = useLocation();
  // Query changes within an admin page can open or close a dialog.
  const route = /^\/admin(\/|$)/.test(location.pathname) ? location.pathname
    : /^\/account(\/|$)/.test(location.pathname) ? location.key : '';
  const [checkedRoute, setCheckedRoute] = useState<string | null>(null);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [checking, setChecking] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [basketError, setBasketError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const sequence = useRef(0), locked = useRef(false), pendingRefresh = useRef(false);
  const identity = useRef<AccountUser | null>(null), basketReady = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const refresh = useCallback(() => {
    if (locked.current) { pendingRefresh.current = true; return; }
    sequence.current++;
    setChecking(true);
    setRevision(n => n + 1);
  }, []);
  const clearIdentity = useCallback(() => {
    if (identity.current) applyAccountBasket(latest.current, { wishlist: [] });
    identity.current = null; setRecordOwner(null); setUser(null); basketReady.current = false;
  }, []);
  const accept = useCallback(async (next: AccountUser | null, ticket: number, mergeGuest = false, wishlistAtCheck?: string[]) => {
    if (ticket !== sequence.current) return;
    if (!next) { if (identity.current) resetCsrf(); clearIdentity(); return; }
    const changed = identity.current?.id !== next.id;
    const wishlistBeforeRead = !identity.current || !changed ? wishlistAtCheck ?? latest.current.wishlist : undefined;
    if (changed && !mergeGuest) resetCsrf();
    if (identity.current && changed) clearIdentity();
    identity.current = next; setRecordOwner(next); setUser(next);
    if (!changed && basketReady.current) return;
    basketReady.current = false;
    try {
      const basket = mergeGuest
        ? await services.basket.mergeGuestIntoAccount({ wishlist: latest.current.wishlist }, crypto.randomUUID())
        : await services.basket.get();
      if (ticket !== sequence.current) return;
      const current = latest.current;
      if (wishlistBeforeRead && current.wishlist !== wishlistBeforeRead) {
        // Preserve explicit clicks made while restoring this browser's saved basket.
        const before = new Set(wishlistBeforeRead);
        const selected = new Set(current.wishlist);
        const saved = new Set(basket.wishlist.filter(id => !before.has(id) || selected.has(id)));
        for (const id of selected) {
          if (!before.has(id)) saved.add(id);
        }
        applyAccountBasket(current, { wishlist: [...saved] });
      } else {
        applyAccountBasket(current, basket);
      }
      basketReady.current = true; setBasketError('');
    } catch (failure) { if (ticket === sequence.current) setBasketError(errorMessage(failure)); }
  }, [services, clearIdentity]);

  useEffect(() => {
    // Drop legacy mock credentials on first visit, including for signed-out users.
    try { if (localStorage.getItem(accountConfig.STORAGE_KEY)) readDatabase(); }
    catch (failure) { setBasketError(errorMessage(failure)); }
    const changed = () => { resetCsrf(); refresh(); };
    const recheck = (event: Event) => {
      setNotice((event as CustomEvent).detail === 'csrf'
        ? 'Your session changed. Review the form and submit it again.'
        : 'Your session has ended. Please sign in again.');
      refresh();
    };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) refresh(); };
    const messages = typeof BroadcastChannel === 'function' ? new BroadcastChannel('compshop-auth') : null;
    channel.current = messages;
    if (messages) messages.onmessage = changed;
    window.addEventListener('account-session-recheck', recheck);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pageshow', restored);
    return () => {
      messages?.close(); channel.current = null;
      window.removeEventListener('account-session-recheck', recheck);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', restored);
    };
  }, [refresh]);

  useEffect(() => {
    if (locked.current) { pendingRefresh.current = true; return; }
    const ticket = ++sequence.current;
    const wishlistAtCheck = latest.current.wishlist;
    setChecking(true); setError('');
    (async () => {
      try { await accept(await services.auth.getCurrentUser(), ticket, false, wishlistAtCheck); }
      catch (failure) {
        if (ticket === sequence.current) { setRecordOwner(null); setError(errorMessage(failure)); }
      } finally {
        if (ticket === sequence.current) { setCheckedRoute(route); setChecking(false); }
      }
    })();
    return () => { if (ticket === sequence.current) sequence.current++; };
  }, [services, revision, route, accept]);

  const initializing = checking || checkedRoute !== route;
  useEffect(() => {
    if (!user || initializing || busy || error || !basketReady.current) return;
    let active = true;
    services.basket.save(user.id, { wishlist: store.wishlist })
      .catch(failure => { if (active) setBasketError(errorMessage(failure)); });
    return () => { active = false; };
  }, [user?.id, store.wishlist, services, initializing, busy, error]);

  async function action(run: (ticket: number) => Promise<void>) {
    if (locked.current || initializing) throw new Error('Please wait for the current account check.');
    locked.current = true; setBusy(true); setNotice('');
    try { await run(++sequence.current); }
    finally {
      locked.current = false; setBusy(false);
      if (pendingRefresh.current) { pendingRefresh.current = false; refresh(); }
    }
  }
  async function endSession(write: () => Promise<void>) {
    try { await write(); }
    catch (failure) {
      if (failure instanceof NetworkError || (failure instanceof ApiError && failure.status >= 500)) pendingRefresh.current = true;
      throw failure;
    }
    clearIdentity(); setBasketError(''); channel.current?.postMessage('changed');
  }
  const canAccessAdmin = !initializing && !error && user?.capabilities?.adminPanel === true;
  return <AuthContext.Provider value={{ user: error ? null : user, initializing, busy, error, notice, basketError, canAccessAdmin, services, refresh,
    register: input => action(async () => { await services.auth.register(input); }),
    login: input => action(async ticket => {
      try { const next = await services.auth.login(input); channel.current?.postMessage('changed'); await accept(next, ticket, true); }
      catch (failure) { clearIdentity(); throw failure; }
    }),
    logout: () => action(() => endSession(() => services.auth.logout())),
    changePassword: input => action(() => endSession(() => services.auth.changePassword(input))),
    updateProfile: name => action(async ticket => {
      const result = await api<{user:AccountUser}>('/api/auth/profile', 'PATCH', {name});
      await accept(result.user, ticket);
      channel.current?.postMessage('changed');
    }),
  }}>{children}</AuthContext.Provider>;
};
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('useAuth must be used within AuthProvider'); return value; }
