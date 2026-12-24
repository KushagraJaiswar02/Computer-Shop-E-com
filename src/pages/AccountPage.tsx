import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Heart,
  Info,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageSquarePlus,
  Package,
  UserCog,
} from 'lucide-react';
import { useAuth } from '../features/account/useAuth';
import { useStore } from '../context/StoreContext';
import { accountConfig, accountLabels } from '../config/account';
import { errorMessage } from '../services/account/validation';
import { FormMessage, panelClass } from '../features/account/AccountUi';
import '../features/account/account.css';

export const AccountPage: React.FC = () => {
  const auth = useAuth();
  const { wishlist } = useStore();
  const navigate = useNavigate();
  const labels = accountLabels();
  const [error, setError] = useState('');

  const links = [
    { to: '/account', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/account/orders', label: labels.plural, icon: Package },
    { to: '/account/requests', label: 'My requests', icon: MessageSquarePlus },
    { to: '/account/wishlist', label: 'Wishlist', icon: Heart, badge: wishlist.length },
    { to: '/account/details', label: 'Account details', icon: UserCog },
    ...(accountConfig.SHOW_ADDRESSES
      ? [{ to: '/account/addresses', label: 'Addresses', icon: MapPin }]
      : []),
  ];

  const logout = async () => {
    setError('');
    try {
      await auth.logout();
      navigate('/login', { replace: true });
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <div className="account-ui min-h-[60vh] bg-surface-soft/60 py-6 dark:bg-background sm:py-8">
      <div className="shop-container">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-xs text-muted dark:text-muted">
          <Link to="/" className="hover:text-accent dark:hover:text-primary transition-colors">
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-main dark:text-main">Account</span>
        </nav>

        {/* Unified Account Header */}
        <header className={`${panelClass} mb-6 flex flex-wrap items-center justify-between gap-4`}>
          <div className="flex items-center gap-3.5 min-w-0">
            <span
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-lg font-bold text-on-primary shadow-xs"
              aria-hidden="true"
            >
              {auth.user?.name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="text-base font-bold text-main dark:text-main truncate">
                {auth.user?.name}
              </p>
              <p className="break-all text-xs text-muted dark:text-muted">
                {auth.user?.email}
              </p>
            </div>
          </div>

          {accountConfig.SHOW_MOCK_NOTICE && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-surface-soft dark:bg-surface-elevated border border-border px-3 py-1.5 text-[11px] text-muted">
              <Info className="w-3.5 h-3.5 text-accent dark:text-primary shrink-0" aria-hidden="true" />
              <span>Saved addresses, wishlists and demo product requests are stored in this browser.</span>
            </div>
          )}
        </header>

        {auth.basketError && (
          <div className="mb-5">
            <FormMessage error={auth.basketError} />
          </div>
        )}

        {/* Sidebar + Main Content */}
        <div className="grid min-w-0 gap-6 lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:gap-7 items-start">
          <aside className="min-w-0 lg:sticky lg:top-24">
            <nav
              aria-label="Account navigation"
              className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:bg-surface lg:dark:bg-surface lg:rounded-2xl lg:border lg:border-border/90 lg:p-2.5 lg:shadow-xs"
            >
              {links.map((link) => {
                const Icon = link.icon;
                return (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    end={link.end}
                    className={({ isActive }) =>
                      `inline-flex min-h-10 shrink-0 items-center justify-between gap-2.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                        isActive
                          ? 'border-primary bg-primary text-on-primary shadow-xs'
                          : 'border-border bg-surface text-main hover:border-primary/60 hover:bg-brand-tint/40 lg:border-transparent lg:bg-transparent lg:hover:bg-surface-soft dark:border-border dark:bg-surface dark:text-main lg:dark:hover:bg-surface-elevated'
                      }`
                    }
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{link.label}</span>
                    </span>
                    {typeof link.badge === 'number' && link.badge > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-surface/90 text-main text-[10px] font-bold">
                        {link.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}

              <div className="hidden lg:block my-1 border-t border-border/70 dark:border-border" />

              <button
                type="button"
                onClick={logout}
                disabled={auth.busy}
                className="inline-flex min-h-10 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-danger-ink hover:bg-danger/10 hover:border-danger/40 lg:border-transparent lg:bg-transparent disabled:opacity-50 dark:border-border dark:bg-surface transition-colors"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{auth.busy ? 'Signing out…' : 'Logout'}</span>
              </button>
            </nav>
            <div className="mt-2">
              <FormMessage error={error} />
            </div>
          </aside>

          <div className="min-w-0">
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  );
};
