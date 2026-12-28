import React, { useId, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Gamepad2,
  HelpCircle,
  Home,
  LayoutGrid,
  PackagePlus,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { useAuth } from '../../features/account/useAuth';
import { useModalFocus } from '../../hooks/useModalFocus';
import { HeaderAccount } from './header/HeaderAccount';
import { HeaderAdminLink } from './header/HeaderActions';
import { RouteContent } from './RouteContent';
import { brandConfig } from '../../config/brand';
import './mobile-store.css';

const tabs = [
  { to: '/', label: 'Home', Icon: Home, end: true },
  { to: '/gaming', label: 'Gaming', Icon: Gamepad2 },
  { to: '/categories', label: 'Categories', Icon: LayoutGrid },
];

const guideItems = [
  {
    Icon: Home,
    title: 'Home, Gaming & Categories',
    text: 'Use the floating bottom bar to jump between deals, gaming gear, and hardware categories.',
  },
  {
    Icon: UserRound,
    title: 'Account menu & appearance',
    text: 'Tap Account on the bottom bar for Dashboard, Wishlist, Cart, Compare, and Sign in or Sign out. Switch day/night mode inside Account.',
  },
  {
    Icon: Search,
    title: 'Search & filters',
    text: 'Tap the search bar at the top to search laptops, GPUs, and components with recent suggestions.',
  },
  {
    Icon: PackagePlus,
    title: 'Request a product',
    text: 'Can’t find a part? Tap the box icon in the top bar to request any hardware item.',
  },
];

const MobileHelpSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const panel = useRef<HTMLElement>(null);
  const titleId = useId();
  useModalFocus(panel, onClose);

  return (
    <div
      className="m-bottom-sheet"
      data-modal-backdrop
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={panel}
        className="m-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="m-sheet-handle" />
        <div className="m-section-head">
          <h2 id={titleId}>Quick Guide</h2>
          <button
            type="button"
            className="m-icon-button"
            style={{ position: 'static' }}
            onClick={onClose}
            aria-label="Close help guide"
          >
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        <div className="m-sheet-content">
          <p className="m-subtitle" style={{ marginTop: 0, marginBottom: 14 }}>
            Here’s how to get around Shridhi Computech on mobile.
          </p>
          <div className="m-help-list">
            {guideItems.map(({ Icon, title, text }) => (
              <div key={title} className="m-help-item">
                <span className="m-help-icon" aria-hidden="true">
                  <Icon size={18} />
                </span>
                <div>
                  <strong>{title}</strong>
                  <p>{text}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="m-help-actions">
            <Link to="/enquiry?request=product" className="m-button" onClick={onClose}>
              <PackagePlus size={18} aria-hidden="true" />
              <span>Request a Product</span>
            </Link>
            <Link to="/contact" className="m-help-secondary" onClick={onClose}>
              Contact Support
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};

export const MobileStoreShell: React.FC = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const auth = useAuth();
  const [helpOpen, setHelpOpen] = useState(false);

  const immersive = pathname.startsWith('/product/') || pathname.startsWith('/checkout');
  const searchMode = pathname === '/search';
  const accountActive =
    pathname === '/account' ||
    pathname.startsWith('/account/') ||
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/cart' ||
    pathname === '/wishlist' ||
    pathname === '/compare';

  return (
    <div className={`mobile-store ${immersive || searchMode ? 'is-immersive' : ''}`} data-mobile-store>
      {!searchMode && (
        <header className="mobile-topbar">
          <Link to="/" className="mobile-logo" aria-label={`${brandConfig.shopName} home`}>
            <img src={brandConfig.logoPath} alt={brandConfig.logoAlt} className="mobile-logo-img" />
            <span className="mobile-logo-text">
              Shridhi <span>Computech</span>
            </span>
          </Link>

          <button
            type="button"
            className="mobile-search-pill"
            onClick={() => navigate('/search')}
            aria-label="Search products"
          >
            <Search size={17} aria-hidden="true" />
            <span>Search laptops, GPUs...</span>
          </button>

          <Link
            to="/enquiry?request=product"
            className="mobile-top-action"
            aria-label="Request a Product"
            title="Request a Product"
          >
            <PackagePlus size={19} aria-hidden="true" />
          </Link>
          <HeaderAdminLink className="mobile-top-action" />
        </header>
      )}

      <main className={`mobile-main ${immersive ? 'mobile-main-immersive' : ''}`}>
        <RouteContent>
          <Outlet />
        </RouteContent>
      </main>

      {!immersive && !searchMode && (
        <>
          <button
            type="button"
            className="mobile-help-fab"
            onClick={() => setHelpOpen(true)}
            aria-label="App guide and help"
            title="Help & guide"
          >
            <HelpCircle size={18} aria-hidden="true" />
          </button>

          <nav className="mobile-bottom-nav" aria-label="Primary navigation">
            {tabs.map(({ to, label, Icon, end }) => {
              const active = end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={active ? 'page' : undefined}
                  className={`mobile-tab ${active ? 'is-active' : ''}`}
                >
                  <span className="mobile-tab-icon">
                    <Icon size={21} strokeWidth={active ? 2.4 : 1.9} />
                  </span>
                  <span>{label}</span>
                </Link>
              );
            })}
            <HeaderAccount
              variant="mobile-nav"
              className="mobile-tab mobile-tab-button"
              active={accountActive}
              label="Account"
            />
          </nav>
        </>
      )}

      {helpOpen && <MobileHelpSheet onClose={() => setHelpOpen(false)} />}
      <span className="sr-only">{auth.user ? `Signed in as ${auth.user.name}` : ''}</span>
    </div>
  );
};
