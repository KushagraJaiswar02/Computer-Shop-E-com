import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, Shield } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { useAuth } from '../../../features/account/useAuth';
import { HeaderAccount } from './HeaderAccount';

const utilityClass = 'shop-icon-button relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-transparent text-muted transition-colors hover:border-border hover:bg-surface-soft hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus dark:text-main dark:hover:border-border dark:hover:bg-surface-elevated dark:hover:text-main';

export const HeaderCompare: React.FC = () => {
  const { compareList } = useStore();

  return (
      <Link to="/compare" className={`${utilityClass} shop-secondary-action`} title={`Compare products${compareList.length ? `, ${compareList.length} selected` : ''}`} aria-label={`Compare products${compareList.length ? `, ${compareList.length} selected` : ''}`}>
        <ArrowLeftRight className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
        {compareList.length > 0 && <span aria-hidden="true" className="absolute right-0 top-0 -translate-y-1/4 translate-x-1/4"><span key={compareList.length} className="header-badge-pop flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-on-primary">{compareList.length}</span></span>}
      </Link>
  );
};

export const HeaderAdminLink = ({ className = `${utilityClass} shop-admin-link` }: { className?: string }) => {
  const { canAccessAdmin } = useAuth();
  if (!canAccessAdmin) return null;
  return <Link to="/admin" className={className} aria-label="Admin panel" title="Admin panel">
    <Shield size={20} aria-hidden="true" />
    <span className="hidden text-sm font-semibold xl:inline">Admin</span>
  </Link>;
};

export const HeaderActions = () => <><HeaderAdminLink /><HeaderAccount className={utilityClass} /></>;
