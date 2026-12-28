import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { GitCompareArrows, Heart, LayoutDashboard, LogIn, LogOut, Moon, ShoppingCart, Sun, UserPlus, UserRound, X } from 'lucide-react';
import { accountConfig } from '../../../config/account';
import { useStore } from '../../../context/StoreContext';
import { useAuth } from '../../../features/account/useAuth';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { errorMessage, safeReturnTo } from '../../../services/account/validation';

interface HeaderAccountProps {
  className: string;
  variant?: 'desktop' | 'mobile-nav';
  active?: boolean;
  label?: string;
}

export const HeaderAccount: React.FC<HeaderAccountProps> = ({
  className,
  variant = 'desktop',
  active = false,
  label = 'Account',
}) => {
  const isMobileNav = variant === 'mobile-nav';
  const auth = useAuth(), mobile = useMediaQuery(accountConfig.MOBILE_QUERY), location = useLocation(), navigate = useNavigate();
  const { theme, toggleTheme, cartCount, compareList } = useStore();
  const [open, setOpen] = useState(false), [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const hoverOpened = useRef(false);
  const returnTo = safeReturnTo(location.pathname + location.search + location.hash);
  const desktopItems: { to: string; label: string; Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>; badge?: number }[] = auth.user
    ? [{ to: '/account', label: 'Account dashboard', Icon: LayoutDashboard }, { to: '/wishlist', label: 'Wishlist', Icon: Heart }, { to: '/cart', label: 'Cart', Icon: ShoppingCart }]
    : [{ to: `/login?returnTo=${encodeURIComponent(returnTo)}`, label: 'Log in', Icon: LogIn }, { to: `/register?returnTo=${encodeURIComponent(returnTo)}`, label: 'Create account', Icon: UserPlus }];
  const mobileItems: { to: string; label: string; Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>; badge?: number }[] = [
    { to: '/account', label: 'Dashboard', Icon: LayoutDashboard, badge: 0 },
    { to: '/compare', label: 'Compare', Icon: GitCompareArrows, badge: compareList.length },
    { to: '/cart', label: 'Cart', Icon: ShoppingCart, badge: cartCount },
    { to: '/wishlist', label: 'Wishlist', Icon: Heart, badge: 0 },
    ...(auth.user
      ? []
      : [
          { to: `/register?returnTo=${encodeURIComponent(returnTo)}`, label: 'Sign up', Icon: UserPlus, badge: 0 },
          { to: `/login?returnTo=${encodeURIComponent(returnTo)}`, label: 'Log in', Icon: LogIn, badge: 0 },
        ]),
  ];
  const items = isMobileNav ? mobileItems : desktopItems;
  useEffect(() => { setOpen(false); setError(''); }, [location.pathname, location.search, mobile, auth.user?.id]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    if (!hoverOpened.current) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const logout = async () => { setError(''); try { await auth.logout(); setOpen(false); navigate('/login'); } catch (failure) { setError(errorMessage(failure)); } };
  const keyDown = (event: React.KeyboardEvent) => {
    const controls = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []);
    const index = controls.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const target = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length;
      controls[target]?.focus();
    } else if (event.key === 'Tab') {
      event.preventDefault(); setOpen(false);
      const all = Array.from(root.current?.closest(isMobileNav ? 'nav' : 'header')?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input') || []).filter(node => !menu.current?.contains(node) && node.getClientRects().length);
      const current = all.indexOf(trigger.current!);
      (all[current + (event.shiftKey ? -1 : 1)] || trigger.current)?.focus();
    }
  };
  const TriggerIcon = open ? X : UserRound;
  const icon = isMobileNav
    ? <span className="mobile-tab-icon"><TriggerIcon aria-hidden="true" size={21} strokeWidth={active || open ? 2.5 : 2} /></span>
    : <TriggerIcon aria-hidden="true" className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />;
  const triggerContent = isMobileNav ? <>{icon}<span>{label}</span></> : icon;
  const triggerClass = isMobileNav ? `${className}${active || open ? ' is-active' : ''}` : className;
  const wrapperClass = isMobileNav ? 'account-rail account-rail-mobile relative flex min-w-0 justify-center' : 'account-rail relative shrink-0';
  const menuClass = isMobileNav ? 'account-menu account-menu-up' : 'account-menu';
  return <div ref={root} className={wrapperClass} onPointerEnter={event => {
    if (!isMobileNav && event.pointerType === 'mouse' && !auth.initializing && !open) { hoverOpened.current = true; setOpen(true); }
  }} onPointerLeave={() => { if (!isMobileNav && hoverOpened.current) { hoverOpened.current = false; setOpen(false); } }}
  onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
  onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
    {auth.initializing ? <button type="button" disabled aria-label="Loading account" className={triggerClass}>{triggerContent}</button> : <>
      {isMobileNav && open && createPortal(
        <div className="account-menu-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />,
        document.body
      )}
      <button ref={trigger} id={`${id}-button`} type="button" aria-label={auth.user ? 'Account menu' : 'Account and sign-in menu'} title={auth.user ? 'Account menu' : 'Account and sign-in menu'} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} className={triggerClass} onClick={() => { setOpen(!open); hoverOpened.current = false; }} onKeyDown={event => { if (event.key === (isMobileNav ? 'ArrowUp' : 'ArrowDown')) { event.preventDefault(); hoverOpened.current = false; setOpen(true); } else if (event.key === 'Escape') { setOpen(false); event.stopPropagation(); } }}>{triggerContent}</button>
      {open && <div ref={menu} id={id} role="menu" aria-labelledby={`${id}-button`} onKeyDown={keyDown} className={menuClass}>
        {items.map(({ to, label: itemLabel, Icon, badge = 0 }) => (
          <Link key={to} role="menuitem" to={to} onClick={() => setOpen(false)}>
            <Icon aria-hidden="true" />
            <span>{badge > 0 ? `${itemLabel} (${badge > 99 ? '99+' : badge})` : itemLabel}</span>
            {isMobileNav && badge > 0 && <b className="account-menu-badge" aria-hidden="true">{badge > 99 ? '99+' : badge}</b>}
          </Link>
        ))}
        {!isMobileNav && <button role="menuitem" type="button" onClick={() => { toggleTheme(); setOpen(false); }}>
          {theme === 'light' ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
          <span>Switch to {theme === 'light' ? 'dark' : 'light'} mode</span>
        </button>}
        {auth.user && <button role="menuitem" type="button" disabled={auth.busy} onClick={logout}>
          <LogOut aria-hidden="true" /><span>{auth.busy ? 'Signing out…' : 'Sign Out'}</span>
        </button>}
        {error && <p role="alert" className="break-words p-3 text-xs text-danger-ink dark:text-danger-ink">{error}</p>}
      </div>}
    </>}
  </div>;
};
