import React, { lazy, Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { Header } from './Header';
import { Footer } from './Footer';
import { CartDrawer } from '../../features/cart/CartDrawer';
import { KeyboardShortcutsModal } from '../shortcuts/KeyboardShortcutsModal';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { TechnicalBackground } from '../home/TechnicalBackground';
import { AnnouncementBar } from './AnnouncementBar';
import { RouteContent } from './RouteContent';


import { PublicCatalogueProvider, CatalogueContext } from '../../context/StoreContext';
import { CatalogStatus } from '../../features/catalog/useCatalog';

const MobileStoreShell = lazy(() => import('./MobileStoreShell').then(module => ({ default: module.MobileStoreShell })));
export const ResponsiveStoreLayout = () => <PublicCatalogueProvider><StoreShell /></PublicCatalogueProvider>;
const StoreShell: React.FC = () => {
  const isMobile = useMediaQuery('(max-width: 767px)');
  const isHomepage = useLocation().pathname === '/';
  useKeyboardShortcuts();
  if (isMobile) return <RouteContent loading="Loading mobile store…"><AnnouncementBar /><MobileStoreShell /></RouteContent>;
  const content = <RouteContent><Outlet /></RouteContent>;
  return <div className="storefront-app min-h-screen flex flex-col bg-background dark:bg-background text-main dark:text-main transition-colors"><AnnouncementBar/><Header/><CartDrawer/><KeyboardShortcutsModal/>{isHomepage ? <div className="homepage-background-context relative isolate flex flex-1 flex-col"><TechnicalBackground/><main className="relative z-10 flex-1">{content}</main><Footer homeBackground/></div> : <><main className="flex-1">{content}</main><Footer/></>}</div>;
};

const MobilePages = lazy(() => import('../../mobile/MobilePages'));
export const ResponsivePage: React.FC<{ screen: string; desktop: React.ReactNode }> = ({screen, desktop}) => {
  const isMobile = useMediaQuery('(max-width: 767px)');
  const catalogue = React.useContext(CatalogueContext);
  if (['home','categories','category','brands','wishlist','compare'].includes(screen) && (catalogue.loading || catalogue.error)) {
    return <CatalogStatus {...catalogue} />;
  }
  return isMobile ? <Suspense fallback={<div className="m-page"><div className="m-skeleton"/></div>}><MobilePages screen={screen}/></Suspense> : <>{desktop}</>;
};
