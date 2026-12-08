import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Home, ShoppingBag } from 'lucide-react';

export const NotFoundPage: React.FC<{account?:boolean}> = ({account=false}) => {
  return (
    <div className="shop-container min-h-[70vh] bg-background dark:bg-background flex items-center justify-center py-6 text-center transition-colors">
      <div className="max-w-md space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-accent/10 dark:bg-accent/10 text-accent dark:text-accent border border-primary dark:border-primary flex items-center justify-center mx-auto">
          <AlertCircle className="w-8 h-8" />
        </div>
        <span className="font-sans text-xs font-bold text-muted uppercase tracking-widest">
          Error 404
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-main dark:text-main">
          {account ? 'Account page not found' : 'Hardware Component Not Found'}
        </h1>
        <p className="text-xs sm:text-sm text-muted dark:text-muted leading-relaxed">
          {account ? 'This account page does not exist.' : 'The requested page, hardware SKU, or brand collection does not exist or has been relocated.'}
        </p>

        <div className="pt-4 flex flex-wrap items-center justify-center gap-3">
          <Link to={account ? '/account' : '/'} className="inline-flex items-center rounded-lg border border-border bg-surface-soft px-4 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-focus">
            <Home aria-hidden="true" className="w-4 h-4 mr-1.5" />
            {account ? 'Back to account' : 'Storefront Home'}
          </Link>
          <Link to="/shop" className="inline-flex items-center rounded-lg border border-primary bg-primary px-4 py-2 text-sm font-medium text-on-primary focus-visible:ring-2 focus-visible:ring-focus">
            <ShoppingBag aria-hidden="true" className="w-4 h-4 mr-1.5" />
            Full Catalog
          </Link>
        </div>
      </div>
    </div>
  );
};
