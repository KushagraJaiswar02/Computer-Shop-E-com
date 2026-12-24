import React from 'react';
import { X } from 'lucide-react';
import { Category, Brand } from '../../types';
import { formatPrice } from '../../lib/utils';

interface ActiveFilterChipsProps {
  activeSearch: string;
  activeCategory: string;
  activeSubcategory: string;
  activeBrands: string[];
  inStockOnly: boolean;
  isDealOnly: boolean;
  minPrice: number;
  maxPrice: number;
  minDataPrice: number;
  maxDataPrice: number;
  specifications?: [string, string][];
  categories: Category[];
  brands: Pick<Brand, 'id' | 'name'>[];
  onRemoveFilter: (key: string, value?: string) => void;
  onClearAll: () => void;
}

export const ActiveFilterChips: React.FC<ActiveFilterChipsProps> = ({
  activeSearch,
  activeCategory,
  activeSubcategory,
  activeBrands,
  inStockOnly,
  isDealOnly,
  minPrice,
  maxPrice,
  minDataPrice,
  maxDataPrice,
  specifications = [],
  categories,
  brands,
  onRemoveFilter,
  onClearAll,
}) => {
  const currentCategory = categories.find((c) => c.id === activeCategory);
  const currentSubcategory = currentCategory?.subcategories.find((s) => s.id === activeSubcategory);
  const hasPriceFilter = maxDataPrice > minDataPrice && (minPrice > minDataPrice || maxPrice < maxDataPrice);

  const hasAnyFilter = Boolean(
    activeSearch ||
      activeCategory ||
      activeSubcategory ||
      activeBrands.length > 0 ||
      inStockOnly ||
      isDealOnly ||
      hasPriceFilter ||
      specifications.length > 0
  );

  if (!hasAnyFilter) return null;

  const chipClass =
    'inline-flex items-center gap-1 rounded-full border pl-2.5 pr-1 py-1 text-xs font-medium leading-none shadow-xs';

  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="mr-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
        Active:
      </span>

      {/* Search query chip */}
      {activeSearch && (
        <span className={`${chipClass} border-border bg-surface text-main dark:border-border dark:bg-surface-elevated dark:text-main`}>
          <span>Search: “{activeSearch}”</span>
          <button
            type="button"
            aria-label="Remove search filter"
            onClick={() => onRemoveFilter('q')}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted hover:bg-surface-soft hover:text-main dark:hover:bg-surface dark:hover:text-main"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      )}

      {/* Category chip */}
      {activeCategory && (
        <span className={`${chipClass} border-primary/60 bg-brand-tint text-accent dark:border-primary/50 dark:bg-primary/15 dark:text-primary`}>
          <span>{currentCategory?.name || activeCategory}</span>
          <button
            type="button"
            aria-label="Remove category filter"
            onClick={() => onRemoveFilter('category')}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-accent hover:bg-primary/15 dark:text-primary dark:hover:bg-primary/25"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      )}

      {/* Subcategory chip */}
      {activeSubcategory && (
        <span className={`${chipClass} border-primary/60 bg-brand-tint text-accent dark:border-primary/50 dark:bg-primary/15 dark:text-primary`}>
          <span>{currentSubcategory?.name || activeSubcategory}</span>
          <button
            type="button"
            aria-label="Remove subcategory filter"
            onClick={() => onRemoveFilter('subcategory')}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-accent hover:bg-primary/15 dark:text-primary dark:hover:bg-primary/25"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      )}

      {/* Selected brands chips */}
      {activeBrands.map((brandId) => {
        const brandObj = brands.find((b) => b.id === brandId);
        const name = brandObj?.name || brandId;

        return (
          <span
            key={brandId}
            className={`${chipClass} border-border bg-surface text-main dark:border-border dark:bg-surface-elevated dark:text-main`}
          >
            <span>Brand: {name}</span>
            <button
              type="button"
              aria-label={`Remove ${name} brand filter`}
              onClick={() => onRemoveFilter('brand', brandId)}
              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted hover:bg-surface-soft hover:text-main dark:hover:bg-surface dark:hover:text-main"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        );
      })}

      {/* Price filter chip */}
      {hasPriceFilter && (
        <span className={`${chipClass} border-border bg-surface text-main dark:border-border dark:bg-surface-elevated dark:text-main`}>
          <span>Price: {formatPrice(minPrice)} – {formatPrice(maxPrice)}</span>
          <button
            type="button"
            aria-label="Remove price filter"
            onClick={() => onRemoveFilter('price')}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted hover:bg-surface-soft hover:text-main dark:hover:bg-surface dark:hover:text-main"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      )}

      {/* On Sale chip */}
      {isDealOnly && (
        <span className={`${chipClass} border-warning/60 bg-warning/10 text-warning-ink dark:border-warning/60 dark:bg-warning/15 dark:text-warning-ink`}>
          <span>On Sale</span>
          <button
            type="button"
            aria-label="Remove on sale filter"
            onClick={() => onRemoveFilter('deal')}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-warning-ink hover:bg-warning/20 dark:hover:bg-warning/25"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      )}

      {/* In stock chip */}
      {inStockOnly && (
        <span className={`${chipClass} border-success/60 bg-success/10 text-success-ink dark:border-success/60 dark:bg-success/15 dark:text-success-ink`}>
          <span>In stock</span>
          <button
            type="button"
            aria-label="Remove in-stock filter"
            onClick={() => onRemoveFilter('inStock')}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-success-ink hover:bg-success/20 dark:hover:bg-success/25"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      )}

      {/* Specification chips */}
      {specifications.map(([specName, specValue]) => (
        <span
          key={specName}
          className={`${chipClass} border-border bg-surface text-main dark:border-border dark:bg-surface-elevated dark:text-main`}
        >
          <span>{specName}: {specValue}</span>
          <button
            type="button"
            aria-label={`Remove ${specName} filter`}
            onClick={() => onRemoveFilter('spec', specName)}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted hover:bg-surface-soft hover:text-main dark:hover:bg-surface dark:hover:text-main"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}

      {/* Clear all action */}
      <button
        type="button"
        onClick={onClearAll}
        className="ml-1 rounded-full px-2.5 py-1 text-xs font-semibold text-accent dark:text-primary hover:bg-brand-tint dark:hover:bg-primary/15 transition-colors"
      >
        Clear all
      </button>
    </div>
  );
};
