import React from 'react';
import { Link } from 'react-router-dom';
import { Cpu, Home, PackageSearch, ShoppingBag } from 'lucide-react';
import { brandConfig } from '../config/brand';

export const NotFoundPage: React.FC<{ account?: boolean }> = ({ account = false }) => {
  return (
    <div className="shop-container min-h-[72vh] flex items-center justify-center py-10 px-4">
      <div className="w-full max-w-xl rounded-3xl border border-border bg-surface p-6 sm:p-10 shadow-sm text-center space-y-6">
        {/* Icon + 404 Readout */}
        <div className="space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-brand-tint dark:bg-primary/15 border border-primary/40 text-accent dark:text-primary flex items-center justify-center mx-auto">
            <Cpu className="w-8 h-8" aria-hidden="true" />
          </div>
          <p className="font-mono text-xs font-bold uppercase tracking-[0.22em] text-accent dark:text-primary">
            {brandConfig.shopName} · Error 404
          </p>
          <div
            className="text-6xl sm:text-7xl font-black font-mono tracking-tight text-main leading-none select-none"
            aria-hidden="true"
          >
            4<span className="text-primary">0</span>4
          </div>
        </div>

        {/* Heading & Copy */}
        <div className="space-y-2">
          <h1 className="text-xl sm:text-2xl font-extrabold text-main">
            {account ? 'Account Page Not Found' : 'Hardware Component Not Found'}
          </h1>
          <p className="text-xs sm:text-sm text-muted leading-relaxed max-w-md mx-auto">
            {account
              ? 'This account section does not exist or may have been moved.'
              : 'The page, SKU, or category you requested could not be detected in our system. It may have been relocated or discontinued.'}
          </p>
        </div>

        {/* Retro BIOS / POST Diagnostic Box */}
        <div className="rounded-xl border border-border bg-surface-soft dark:bg-surface-elevated p-4 text-left font-mono text-[11px] sm:text-xs space-y-1.5 overflow-x-auto">
          <div className="flex items-center gap-1.5 pb-2 mb-1 border-b border-border/70">
            <span className="w-2.5 h-2.5 rounded-full bg-danger/80" aria-hidden="true" />
            <span className="w-2.5 h-2.5 rounded-full bg-warning/80" aria-hidden="true" />
            <span className="w-2.5 h-2.5 rounded-full bg-success/80" aria-hidden="true" />
            <span className="ml-2 text-[10px] text-muted uppercase tracking-wider">
              post_diagnostics.log
            </span>
          </div>
          <p className="text-muted">
            <span className="text-accent dark:text-primary font-bold">&gt;</span> Checking storefront bus…{' '}
            <span className="text-success-ink font-semibold">OK</span>
          </p>
          <p className="text-muted">
            <span className="text-accent dark:text-primary font-bold">&gt;</span> Locating requested path…{' '}
            <span className="text-danger-ink font-semibold">[MISSING]</span>
          </p>
          <p className="text-muted flex items-center gap-1">
            <span className="text-accent dark:text-primary font-bold">&gt;</span>
            <span>STATUS: {account ? 'ERR_404_ACCOUNT_ROUTE' : 'ERR_404_NOT_FOUND'}</span>
            <span className="boot-cursor inline-block w-1.5 h-3.5 bg-primary ml-0.5" aria-hidden="true" />
          </p>
        </div>

        {/* Actions */}
        <div className="pt-1 flex flex-wrap items-center justify-center gap-3">
          <Link
            to={account ? '/account' : '/'}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-primary bg-primary px-4 py-2 text-xs sm:text-sm font-bold text-on-primary shadow-xs hover:bg-primary-hover transition-colors focus-visible:ring-2 focus-visible:ring-focus"
          >
            <Home aria-hidden="true" className="w-4 h-4" />
            <span>{account ? 'Back to Account' : 'Storefront Home'}</span>
          </Link>
          <Link
            to="/shop"
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-soft px-4 py-2 text-xs sm:text-sm font-semibold text-main hover:border-primary/60 transition-colors focus-visible:ring-2 focus-visible:ring-focus"
          >
            <ShoppingBag aria-hidden="true" className="w-4 h-4" />
            <span>Browse Catalog</span>
          </Link>
          {!account && (
            <Link
              to="/enquiry?request=product"
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-4 py-2 text-xs sm:text-sm font-semibold text-muted hover:text-main hover:border-primary/60 transition-colors focus-visible:ring-2 focus-visible:ring-focus"
            >
              <PackageSearch aria-hidden="true" className="w-4 h-4" />
              <span>Request a Product</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
