import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpDown } from 'lucide-react';

interface ShopHeaderProps {
  totalCount: number;
  sortBy: string;
  onSortChange: (newSort: string) => void;
}

export const ShopHeader: React.FC<ShopHeaderProps> = ({
  totalCount,
  sortBy,
  onSortChange,
}) => {
  return (
    <div className="mb-4">
      {/* Small Breadcrumbs */}
      <nav aria-label="Breadcrumb" className="mb-1.5">
        <ol className="flex items-center gap-1.5 text-[11px] font-sans text-muted dark:text-muted">
          <li>
            <Link to="/" className="hover:text-accent dark:hover:text-accent transition-colors">
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li className="font-semibold text-main dark:text-main">Catalog</li>
        </ol>
      </nav>

      {/* Compact Row: "Catalog" + pill count on left, Sort pill on right */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-border/80 dark:border-border">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-main dark:text-main">
            Catalog
          </h1>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-surface dark:bg-surface-elevated border border-border dark:border-border text-xs font-semibold text-muted dark:text-muted shadow-xs">
            {totalCount} {totalCount === 1 ? 'product' : 'products'}
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-surface dark:bg-surface border border-border dark:border-border shadow-xs hover:border-control/60 transition-colors shrink-0">
          <ArrowUpDown className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />
          <label htmlFor="catalog-sort" className="hidden sm:inline text-xs text-muted dark:text-muted font-medium">
            Sort:
          </label>
          <select
            id="catalog-sort"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
            className="bg-transparent border-0 text-main dark:text-main text-xs font-semibold focus:outline-none cursor-pointer pr-1"
          >
            <option value="featured">Recommended</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="newest">Newest Releases</option>
            <option value="discount">Biggest Discount</option>
          </select>
        </div>
      </div>
    </div>
  );
};
