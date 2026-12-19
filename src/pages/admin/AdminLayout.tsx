import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Boxes,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock,
  CreditCard,
  ExternalLink,
  Home,
  Image,
  LayoutDashboard,
  ListTree,
  type LucideProps,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  Package,
  RotateCcw,
  Search,
  Settings,
  ShoppingBag,
  Star,
  Sun,
  Tag,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useModalFocus } from '../../hooks/useModalFocus';
import { RouteContent } from '../../components/layout/RouteContent';
import { brandConfig } from '../../config/brand';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useAuth } from '../../features/account/useAuth';
import { AdminButton, AdminHelp, AdminModal, AdminToastProvider } from './AdminUi';
import './admin.css';

interface NavItem {
  label: string;
  path: string;
  icon: React.ComponentType<LucideProps>;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export const adminNavigationGroups: NavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { label: 'Dashboard', path: '/admin', icon: LayoutDashboard },
      { label: 'Activity', path: '/admin/history', icon: Clock },
    ],
  },
  {
    id: 'catalogue',
    label: 'Catalogue',
    items: [
      { label: 'All Products', path: '/admin/products', icon: Package },
      { label: 'Categories', path: '/admin/categories', icon: ListTree },
      { label: 'Brands & Series', path: '/admin/brands', icon: Tag },
      { label: 'Archive', path: '/admin/archive', icon: Archive },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    items: [
      { label: 'Inventory Overview', path: '/admin/inventory', icon: Boxes },
      { label: 'Low Stock', path: '/admin/inventory?stock=low', icon: AlertTriangle },
    ],
  },
  {
    id: 'orders',
    label: 'Orders',
    items: [
      { label: 'All Orders', path: '/admin/orders', icon: ShoppingBag },
      { label: 'Enquiries', path: '/admin/enquiries', icon: MessageSquare },
    ],
  },
  {
    id: 'customers',
    label: 'Customers',
    items: [{ label: 'All Customers', path: '/admin/customers', icon: Users }],
  },
  {
    id: 'storefront',
    label: 'Storefront',
    items: [
      { label: 'Homepage', path: '/admin/homepage-builder', icon: Home },
      { label: 'Banners', path: '/admin/banners', icon: Image },
      { label: 'Featured', path: '/admin/featured', icon: Star },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    items: [
      { label: 'Deals', path: '/admin/deals', icon: CircleDollarSign },
      { label: 'Announcement Bar', path: '/admin/announcement', icon: Megaphone },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    items: [
      { label: 'Payments', path: '/admin/payments', icon: CreditCard },
      { label: 'Refunds', path: '/admin/refunds', icon: RotateCcw },
      { label: 'Exceptions', path: '/admin/payment-exceptions', icon: AlertTriangle },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [{ label: 'Store Settings', path: '/admin/settings', icon: Settings }],
  },
];

export const adminNavigation = adminNavigationGroups.flatMap(g =>
  g.items.map((item, idx) => ({ ...item, group: idx === 0 ? g.label : undefined }))
);

function isItemActive(itemPath: string, pathname: string, search: string): boolean {
  if (itemPath === '/admin/inventory?stock=low') {
    return pathname === '/admin/inventory' && new URLSearchParams(search).get('stock') === 'low';
  }
  if (itemPath === '/admin/inventory') {
    return pathname.startsWith('/admin/inventory') && new URLSearchParams(search).get('stock') !== 'low';
  }
  return pathname === itemPath;
}

export const AdminLayout: React.FC = () => {
  const mobile = useMediaQuery('(max-width: 900px)');
  const location = useLocation();
  const navigate = useNavigate();
  const auth = useAuth();

  const [adminTheme, setAdminTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('compshop_admin_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      /* Use system preference. */
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    try {
      localStorage.setItem('compshop_admin_theme', adminTheme);
    } catch {
      /* Theme still works. */
    }
  }, [adminTheme]);

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('compshop_admin_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('compshop_admin_nav_groups');
      if (saved) return JSON.parse(saved) as Record<string, boolean>;
    } catch {
      /* Default all expanded. */
    }
    return Object.fromEntries(adminNavigationGroups.map(g => [g.id, true]));
  });

  const [drawer, setDrawer] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  const sidebar = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const userMenu = useRef<HTMLDetailsElement>(null);

  const activeInfo = useMemo(() => {
    for (const group of adminNavigationGroups) {
      const match = group.items.find(item => isItemActive(item.path, location.pathname, location.search));
      if (match) return { group, item: match };
    }
    if (location.pathname.startsWith('/admin/inventory/')) {
      return {
        group: adminNavigationGroups.find(g => g.id === 'inventory')!,
        item: { label: 'Product Stock Detail', path: location.pathname, icon: Boxes },
      };
    }
    return { group: undefined, item: { label: 'Admin', path: '/admin', icon: LayoutDashboard } };
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (activeInfo.group && openGroups[activeInfo.group.id] === false) {
      setOpenGroups(prev => ({ ...prev, [activeInfo.group!.id]: true }));
    }
  }, [activeInfo.group]);

  useEffect(() => {
    try {
      localStorage.setItem('compshop_admin_nav_groups', JSON.stringify(openGroups));
    } catch {
      /* Ignore storage error. */
    }
  }, [openGroups]);

  useEffect(() => {
    setDrawer(false);
    setSearchOpen(false);
    if (userMenu.current) userMenu.current.open = false;
  }, [location.pathname, location.search]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobile) setDrawer(false);
  }, [mobile]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (userMenu.current && !userMenu.current.contains(event.target as Node)) userMenu.current.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && userMenu.current?.open) {
        userMenu.current.open = false;
        userMenu.current.querySelector<HTMLElement>('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.key === '/' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !target.closest('input,textarea,select,[contenteditable=true],[role=dialog]')
      ) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  useModalFocus(sidebar, () => setDrawer(false), mobile && drawer);

  const toggleGroup = (id: string) => {
    setOpenGroups(prev => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  return (
    <div data-theme={adminTheme} className={`admin-app ${collapsed ? 'au-collapsed' : ''}`}>
      <AdminToastProvider>
        {drawer && (
          <div
            className="au-drawer-backdrop"
            data-modal-backdrop
            aria-hidden="true"
            onClick={() => setDrawer(false)}
          />
        )}
        <aside
          id="admin-sidebar"
          ref={sidebar}
          tabIndex={-1}
          {...(mobile && !drawer ? { inert: '' } : {})}
          className={`au-sidebar ${drawer ? 'open' : ''}`}
          aria-label="Admin navigation"
          role={drawer ? 'dialog' : undefined}
          aria-modal={drawer ? true : undefined}
        >
          <Link to="/admin" className="au-brand">
            <img
              className="au-brand-mark"
              src={brandConfig.logoPath}
              alt={brandConfig.logoAlt}
              width={32}
              height={32}
            />
            <span className="au-brand-copy">
              {brandConfig.shopName}
              <small>Admin Console</small>
            </span>
          </Link>

          <nav>
            {adminNavigationGroups.map(group => {
              const expanded = collapsed ? true : (openGroups[group.id] ?? true);
              return (
                <div className="au-group" key={group.id}>
                  <button
                    type="button"
                    className="au-group-btn"
                    aria-expanded={expanded}
                    onClick={() => toggleGroup(group.id)}
                  >
                    <span>{group.label}</span>
                    {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                  {expanded && (
                    <div className="au-group-items">
                      {group.items.map(item => {
                        const active = isItemActive(item.path, location.pathname, location.search);
                        const Icon = item.icon;
                        return (
                          <Link
                            key={item.path}
                            className={`au-nav-item ${active ? 'active' : ''}`}
                            aria-current={active ? 'page' : undefined}
                            to={item.path}
                            title={collapsed ? item.label : undefined}
                          >
                            <Icon size={16} />
                            <span className="au-nav-label">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="au-sidebar-foot">
            <AdminButton
              size="sm"
              className="au-collapse"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => {
                const next = !collapsed;
                setCollapsed(next);
                try {
                  localStorage.setItem('compshop_admin_collapsed', String(next));
                } catch {
                  /* Ignore storage error. */
                }
              }}
            >
              {collapsed ? <ChevronRight size={16} /> : <><ChevronLeft size={16} /> Collapse</>}
            </AdminButton>
            <AdminButton size="sm" className="au-mobile-menu" onClick={() => setDrawer(false)}>
              <X size={16} /> Close menu
            </AdminButton>
          </div>
        </aside>

        <div className="au-workspace">
          <header className="au-topbar">
            <button
              ref={menuButton}
              type="button"
              className="au-button sm au-mobile-menu"
              aria-label="Open navigation"
              aria-controls="admin-sidebar"
              aria-expanded={drawer}
              onClick={() => setDrawer(true)}
            >
              <Menu size={18} />
            </button>

            <div className="au-topbar-page">
              <nav aria-label="Breadcrumb" className="au-crumbs">
                <Link to="/admin">Admin</Link>
                {activeInfo.group && (
                  <>
                    <span>/</span>
                    <span>{activeInfo.group.label}</span>
                  </>
                )}
                <span>/</span>
                <span aria-current="page">{activeInfo.item.label}</span>
              </nav>
              <div className="au-title">{activeInfo.item.label}</div>
            </div>

            <div className="au-topbar-actions">
              <button
                type="button"
                className="au-button sm au-global-search"
                onClick={() => setSearchOpen(true)}
              >
                <span>
                  <Search size={14} />
                  <span>Search orders…</span>
                </span>
                <kbd className="au-kbd">/</kbd>
              </button>

              <AdminHelp />

              <Link to="/" className="au-button sm au-view-store" style={{ textDecoration: 'none' }}>
                <ExternalLink size={14} />
                <span>Storefront</span>
              </Link>

              <AdminButton
                size="sm"
                aria-label={`Switch to ${adminTheme === 'dark' ? 'light' : 'dark'} mode`}
                onClick={() => setAdminTheme(value => (value === 'dark' ? 'light' : 'dark'))}
              >
                {adminTheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              </AdminButton>

              <details ref={userMenu} className="au-user-menu">
                <summary className="au-button sm" aria-label="Your account">
                  <UserRound size={15} />
                  <span className="hidden lg:inline">{auth.user?.name.split(' ')[0] || 'Admin'}</span>
                </summary>
                <div className="au-user-popover">
                  <strong>{auth.user?.name || 'Administrator'}</strong>
                  <p>{auth.user?.email || 'Signed in'}</p>
                  <div className="au-stack" style={{ gap: '8px' }}>
                    <Link className="au-link" to="/account">My account</Link>
                    {auth.user ? (
                      <AdminButton
                        size="sm"
                        onClick={async () => {
                          try {
                            await auth.logout();
                            navigate('/login');
                          } catch (failure) {
                            setError(failure instanceof Error ? failure.message : 'Could not sign out.');
                          }
                        }}
                      >
                        Sign out
                      </AdminButton>
                    ) : (
                      <Link className="au-link" to="/login?returnTo=%2Fadmin">Sign in</Link>
                    )}
                    {error && <p role="alert" className="au-error">{error}</p>}
                  </div>
                </div>
              </details>
            </div>
          </header>

          <main className="au-content" tabIndex={-1}>
            <div key={`${location.pathname}${location.search}`} className="au-page-enter">
              <RouteContent loading="Loading admin page…">
                <Outlet />
              </RouteContent>
            </div>
          </main>
        </div>

        {searchOpen && (
          <AdminModal title="Search orders" onClose={() => setSearchOpen(false)}>
            <form
              className="au-stack"
              onSubmit={event => {
                event.preventDefault();
                if (!query.trim()) return;
                setSearchOpen(false);
                navigate(`/admin/orders?q=${encodeURIComponent(query.trim())}`);
              }}
            >
              <label className="au-search">
                <Search size={16} />
                <input
                  autoFocus
                  aria-label="Order search"
                  placeholder="Enter order ID or customer details…"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                />
              </label>
              <p className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
                Press Enter to search stored orders in the database.
              </p>
              <div className="au-actions" style={{ justifyContent: 'flex-end' }}>
                <AdminButton onClick={() => setSearchOpen(false)}>Cancel</AdminButton>
                <AdminButton type="submit" variant="primary" disabled={!query.trim()}>
                  Search orders
                </AdminButton>
              </div>
            </form>
          </AdminModal>
        )}
      </AdminToastProvider>
    </div>
  );
};
