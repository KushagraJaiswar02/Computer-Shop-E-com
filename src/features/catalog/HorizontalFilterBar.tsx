import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  IndianRupee,
  Percent,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tag,
  X,
} from 'lucide-react';
import type { Brand, Category } from '../../types';
import { categoryIcon } from '../../data/categories';
import { formatPrice } from '../../lib/utils';

interface HorizontalFilterBarProps {
  categories: Category[];
  activeCategory: string;
  activeSubcategory: string;
  onSelectCategory: (categoryId: string | null, subcategoryId?: string | null) => void;
  brands: Pick<Brand, 'id' | 'name'>[];
  activeBrands: string[];
  onToggleBrand: (brandId: string) => void;
  onClearBrands: () => void;
  priceRange: [number, number];
  minDataPrice: number;
  maxDataPrice: number;
  onPriceChange: (min: number, max: number) => void;
  isDealOnly: boolean;
  onToggleDeal: (deal: boolean) => void;
  inStockOnly: boolean;
  onToggleInStock: (inStock: boolean) => void;
  specs?: { _id: string; values: string[] }[];
  activeSpecs?: [string, string][];
  onSelectSpec?: (name: string, value: string) => void;
  facetsError?: string;
  onRetryFacets?: () => void;
}

interface FilterDropdownProps {
  id: string;
  label: React.ReactNode;
  isOpen: boolean;
  isActive?: boolean;
  variant?: 'category' | 'filter';
  onToggle: () => void;
  panelClassName?: string;
  buttonRef?: (el: HTMLButtonElement | null) => void;
  ariaLabel?: string;
  children: React.ReactNode;
}

const FilterDropdown: React.FC<FilterDropdownProps> = ({
  id,
  label,
  isOpen,
  isActive = false,
  variant = 'filter',
  onToggle,
  panelClassName = 'w-64',
  buttonRef,
  ariaLabel,
  children,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [offsetLeft, setOffsetLeft] = useState(0);
  const panelId = `${useId()}-${id}`;

  useLayoutEffect(() => {
    if (!isOpen) {
      setOffsetLeft(0);
      return;
    }

    const updatePosition = () => {
      const trigger = triggerRef.current;
      const panel = panelRef.current;
      if (!trigger || !panel) return;
      const triggerRect = trigger.getBoundingClientRect();
      const panelWidth = panel.offsetWidth;
      const viewportWidth = document.documentElement.clientWidth;
      const padding = 12;
      const maxAllowedLeft = Math.max(padding, viewportWidth - padding - panelWidth);
      const clampedViewportLeft = Math.min(triggerRect.left, maxAllowedLeft);
      setOffsetLeft(Math.round(clampedViewportLeft - triggerRect.left));
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [isOpen]);

  const isCategory = variant === 'category';
  const radiusClass = isCategory ? 'rounded-full' : 'rounded-xl';

  const stateClass = isActive
    ? isCategory
      ? 'border-primary bg-primary text-on-primary font-semibold shadow-sm hover:bg-primary-hover'
      : 'border-primary/80 bg-brand-tint text-accent dark:border-primary/70 dark:bg-primary/15 dark:text-primary font-semibold shadow-sm'
    : 'border-border dark:border-border bg-surface dark:bg-surface text-main dark:text-main font-medium shadow-xs hover:border-primary/60 hover:bg-brand-tint/40 dark:hover:bg-surface-elevated hover:shadow-sm';

  const chevronClass = isActive && isCategory
    ? 'text-on-primary/80'
    : isActive
      ? 'text-accent dark:text-primary'
      : 'text-muted';

  return (
    <div className="relative inline-block">
      <button
        ref={(el) => {
          triggerRef.current = el;
          buttonRef?.(el);
        }}
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        aria-haspopup="true"
        aria-label={ariaLabel}
        onClick={onToggle}
        className={`h-9 px-3.5 ${radiusClass} border inline-flex items-center gap-1.5 text-xs transition-all duration-150 whitespace-nowrap ${stateClass} ${
          isOpen ? 'ring-2 ring-focus/25 border-primary' : ''
        }`}
      >
        {label}
        <ChevronDown
          aria-hidden="true"
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          } ${chevronClass}`}
        />
      </button>

      {isOpen && (
        <div
          ref={panelRef}
          id={panelId}
          style={{ left: `${offsetLeft}px` }}
          className={`absolute top-full mt-2 z-30 max-w-[calc(100vw-24px)] rounded-2xl border border-border/90 dark:border-border bg-surface dark:bg-surface-elevated shadow-lg ring-1 ring-black/5 dark:ring-white/10 ${panelClassName}`}
        >
          {children}
        </div>
      )}
    </div>
  );
};

export const HorizontalFilterBar: React.FC<HorizontalFilterBarProps> = ({
  categories,
  activeCategory,
  activeSubcategory,
  onSelectCategory,
  brands,
  activeBrands,
  onToggleBrand,
  onClearBrands,
  priceRange,
  minDataPrice,
  maxDataPrice,
  onPriceChange,
  isDealOnly,
  onToggleDeal,
  inStockOnly,
  onToggleInStock,
  specs = [],
  activeSpecs = [],
  onSelectSpec,
  facetsError,
  onRetryFacets,
}) => {
  const barRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [brandSearch, setBrandSearch] = useState('');
  const [optimisticBrands, setOptimisticBrands] = useState<string[]>(activeBrands);
  const [optimisticDeal, setOptimisticDeal] = useState<boolean>(isDealOnly);
  const [localMinPrice, setLocalMinPrice] = useState<string>(priceRange[0].toString());
  const [localMaxPrice, setLocalMaxPrice] = useState<string>(priceRange[1].toString());

  useEffect(() => {
    setOptimisticBrands(activeBrands);
  }, [activeBrands]);

  useEffect(() => {
    setOptimisticDeal(isDealOnly);
  }, [isDealOnly]);

  useEffect(() => {
    setLocalMinPrice(priceRange[0].toString());
    setLocalMaxPrice(priceRange[1].toString());
  }, [priceRange]);

  useEffect(() => {
    if (!openDropdown) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!barRef.current?.contains(event.target as Node)) {
        setOpenDropdown(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        const trigger = triggerRefs.current.get(openDropdown);
        setOpenDropdown(null);
        trigger?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openDropdown]);

  useEffect(() => {
    if (openDropdown !== 'brand' && brandSearch) {
      setBrandSearch('');
    }
  }, [openDropdown, brandSearch]);

  const filteredBrands = useMemo(() => {
    const q = brandSearch.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter((b) => b.name.toLowerCase().includes(q));
  }, [brands, brandSearch]);

  const hasPriceBounds = maxDataPrice > minDataPrice;
  const hasPriceFilter = hasPriceBounds && (priceRange[0] > minDataPrice || priceRange[1] < maxDataPrice);

  const handleApplyPrice = () => {
    if (!hasPriceBounds) return;
    const parsedMin = Number(localMinPrice);
    const parsedMax = Number(localMaxPrice);
    const min = Math.max(
      minDataPrice,
      Math.min(Number.isFinite(parsedMin) && localMinPrice.trim() !== '' ? parsedMin : minDataPrice, maxDataPrice)
    );
    const max = Math.min(
      maxDataPrice,
      Math.max(Number.isFinite(parsedMax) && localMaxPrice.trim() !== '' ? parsedMax : maxDataPrice, min)
    );
    setLocalMinPrice(min.toString());
    setLocalMaxPrice(max.toString());
    onPriceChange(min, max);
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!hasPriceBounds) return;
    const maxVal = Math.max(priceRange[0], Number(e.target.value));
    setLocalMaxPrice(maxVal.toString());
    onPriceChange(priceRange[0], maxVal);
  };

  const toggleDropdown = (id: string) => {
    setOpenDropdown((prev) => (prev === id ? null : id));
  };

  const setTriggerRef = (id: string) => (el: HTMLButtonElement | null) => {
    triggerRefs.current.set(id, el);
  };

  return (
    <div ref={barRef} className="mb-4 space-y-2.5" role="region" aria-label="Catalogue filters">
      {/* Row 1: Floating Category Pills (from database, no heading) */}
      {categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {categories.map((category) => {
            const isCategoryActive = activeCategory === category.id;
            const dropdownId = `cat:${category.id}`;
            const Icon = categoryIcon(category.slug);
            const activeSub = isCategoryActive
              ? category.subcategories.find((s) => s.id === activeSubcategory)
              : undefined;

            if (category.subcategories.length === 0) {
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={isCategoryActive}
                  onClick={() => {
                    setOpenDropdown(null);
                    onSelectCategory(isCategoryActive ? null : category.id, null);
                  }}
                  className={`h-9 px-3.5 rounded-full border inline-flex items-center gap-1.5 text-xs transition-all duration-150 whitespace-nowrap ${
                    isCategoryActive
                      ? 'border-primary bg-primary text-on-primary font-semibold shadow-sm hover:bg-primary-hover'
                      : 'border-border dark:border-border bg-surface dark:bg-surface text-main dark:text-main font-medium shadow-xs hover:border-primary/60 hover:bg-brand-tint/40 dark:hover:bg-surface-elevated hover:shadow-sm'
                  }`}
                >
                  <Icon
                    aria-hidden="true"
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isCategoryActive ? 'text-on-primary' : 'text-accent dark:text-primary'
                    }`}
                  />
                  <span>{category.name}</span>
                </button>
              );
            }

            return (
              <FilterDropdown
                key={category.id}
                id={dropdownId}
                variant="category"
                buttonRef={setTriggerRef(dropdownId)}
                isOpen={openDropdown === dropdownId}
                isActive={isCategoryActive}
                onToggle={() => toggleDropdown(dropdownId)}
                panelClassName="w-64 p-2"
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <Icon
                      aria-hidden="true"
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isCategoryActive ? 'text-on-primary' : 'text-accent dark:text-primary'
                      }`}
                    />
                    <span>{category.name}</span>
                    {activeSub && (
                      <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-full bg-on-primary/15 text-[10px] font-bold leading-none max-w-[8rem] truncate">
                        {activeSub.name}
                      </span>
                    )}
                  </span>
                }
              >
                <div className="space-y-0.5 text-xs">
                  <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                    {category.name}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (isCategoryActive && !activeSubcategory) {
                        onSelectCategory(null);
                      } else {
                        onSelectCategory(category.id, null);
                      }
                      setOpenDropdown(null);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                      isCategoryActive && !activeSubcategory
                        ? 'bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary font-semibold'
                        : 'text-main dark:text-main hover:bg-surface-soft dark:hover:bg-surface'
                    }`}
                  >
                    <span>All {category.name}</span>
                    {isCategoryActive && !activeSubcategory && (
                      <Check className="w-3.5 h-3.5 shrink-0 text-accent dark:text-primary" />
                    )}
                  </button>

                  <div className="my-1 border-t border-border/60 dark:border-border" />

                  {category.subcategories.map((sub) => {
                    const isSubActive = isCategoryActive && activeSubcategory === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          if (isSubActive) {
                            onSelectCategory(category.id, null);
                          } else {
                            onSelectCategory(category.id, sub.id);
                          }
                          setOpenDropdown(null);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                          isSubActive
                            ? 'bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary font-semibold'
                            : 'text-main dark:text-main hover:bg-surface-soft dark:hover:bg-surface'
                        }`}
                      >
                        <span className="truncate">{sub.name}</span>
                        {isSubActive && (
                          <Check className="w-3.5 h-3.5 shrink-0 text-accent dark:text-primary" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </FilterDropdown>
            );
          })}
        </div>
      )}

      {/* Row 2: Organized Refinement Filters (Brand, Price, On Sale, Availability, Specs) */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Brand Dropdown (Searchable + Multi-select Checkboxes) */}
        <FilterDropdown
          id="brand"
          buttonRef={setTriggerRef('brand')}
          isOpen={openDropdown === 'brand'}
          isActive={optimisticBrands.length > 0}
          onToggle={() => toggleDropdown('brand')}
          panelClassName="w-64 sm:w-72 p-3"
          label={
            <span className="inline-flex items-center gap-1.5">
              <Tag
                aria-hidden="true"
                className={`w-3.5 h-3.5 shrink-0 ${
                  optimisticBrands.length > 0 ? 'text-accent dark:text-primary' : 'text-muted'
                }`}
              />
              <span>Brand</span>
              {optimisticBrands.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-primary text-on-primary text-[10px] font-bold leading-none">
                  {optimisticBrands.length}
                </span>
              )}
            </span>
          }
        >
          <div className="space-y-2.5 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={brandSearch}
                onChange={(e) => setBrandSearch(e.target.value)}
                placeholder="Search brands..."
                aria-label="Search brands"
                className="w-full h-8 pl-8 pr-7 rounded-xl border border-border dark:border-border bg-surface-soft/70 dark:bg-surface text-xs text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary"
              />
              {brandSearch && (
                <button
                  type="button"
                  onClick={() => setBrandSearch('')}
                  aria-label="Clear brand search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-main"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {optimisticBrands.length > 0 && (
              <div className="flex items-center justify-between px-1 text-[11px]">
                <span className="text-muted font-medium">{optimisticBrands.length} selected</span>
                <button
                  type="button"
                  onClick={() => {
                    setOptimisticBrands([]);
                    onClearBrands();
                  }}
                  className="font-semibold text-accent dark:text-primary hover:underline"
                >
                  Clear
                </button>
              </div>
            )}

            <div className="max-h-56 overflow-y-auto pr-0.5 space-y-0.5">
              {filteredBrands.length > 0 ? (
                filteredBrands.map((b) => {
                  const isChecked = optimisticBrands.includes(b.id);
                  return (
                    <label
                      key={b.id}
                      className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary font-semibold'
                          : 'text-main dark:text-main hover:bg-surface-soft dark:hover:bg-surface'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          setOptimisticBrands((prev) =>
                            prev.includes(b.id) ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                          );
                          onToggleBrand(b.id);
                        }}
                        className="h-3.5 w-3.5 rounded border-control text-primary focus:ring-focus shrink-0"
                      />
                      <span className="truncate">{b.name}</span>
                    </label>
                  );
                })
              ) : (
                <p className="text-[11px] text-muted py-3 text-center">
                  No brands matching “{brandSearch}”
                </p>
              )}
            </div>
          </div>
        </FilterDropdown>

        {/* Price Popover (Min/Max Inputs + Range Slider) */}
        <FilterDropdown
          id="price"
          buttonRef={setTriggerRef('price')}
          isOpen={openDropdown === 'price'}
          isActive={hasPriceFilter}
          onToggle={() => toggleDropdown('price')}
          panelClassName="w-80 p-4"
          label={
            <span className="inline-flex items-center gap-1.5">
              <IndianRupee
                aria-hidden="true"
                className={`w-3.5 h-3.5 shrink-0 ${
                  hasPriceFilter ? 'text-accent dark:text-primary' : 'text-muted'
                }`}
              />
              <span>
                {hasPriceFilter
                  ? `${formatPrice(priceRange[0])} – ${formatPrice(priceRange[1])}`
                  : 'Price'}
              </span>
            </span>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-main dark:text-main">Price range</span>
              {hasPriceFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalMinPrice(minDataPrice.toString());
                    setLocalMaxPrice(maxDataPrice.toString());
                    onPriceChange(minDataPrice, maxDataPrice);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent dark:text-primary hover:underline"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1 min-w-0">
                <label htmlFor="filter-price-min" className="text-[11px] text-muted block mb-1">
                  Min
                </label>
                <div className="relative">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted text-xs">₹</span>
                  <input
                    id="filter-price-min"
                    type="number"
                    min={minDataPrice}
                    max={maxDataPrice}
                    value={localMinPrice}
                    disabled={!hasPriceBounds}
                    onChange={(e) => setLocalMinPrice(e.target.value)}
                    onBlur={handleApplyPrice}
                    onKeyDown={(e) => e.key === 'Enter' && handleApplyPrice()}
                    className="w-full h-8 pl-6 pr-2 text-xs rounded-xl border border-border dark:border-border bg-surface dark:bg-surface text-main dark:text-main focus:outline-none focus:border-primary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </div>
              </div>

              <span className="text-muted pb-1.5">–</span>

              <div className="flex-1 min-w-0">
                <label htmlFor="filter-price-max" className="text-[11px] text-muted block mb-1">
                  Max
                </label>
                <div className="relative">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted text-xs">₹</span>
                  <input
                    id="filter-price-max"
                    type="number"
                    min={minDataPrice}
                    max={maxDataPrice}
                    value={localMaxPrice}
                    disabled={!hasPriceBounds}
                    onChange={(e) => setLocalMaxPrice(e.target.value)}
                    onBlur={handleApplyPrice}
                    onKeyDown={(e) => e.key === 'Enter' && handleApplyPrice()}
                    className="w-full h-8 pl-6 pr-2 text-xs rounded-xl border border-border dark:border-border bg-surface dark:bg-surface text-main dark:text-main focus:outline-none focus:border-primary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={!hasPriceBounds}
                onClick={handleApplyPrice}
                className="h-8 px-3 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover transition-colors disabled:opacity-50 shrink-0 shadow-xs"
              >
                Apply
              </button>
            </div>

            <div>
              <input
                type="range"
                min={minDataPrice}
                max={Math.max(minDataPrice, maxDataPrice)}
                step={hasPriceBounds ? Math.max(100, Math.floor((maxDataPrice - minDataPrice) / 100)) : 1}
                disabled={!hasPriceBounds}
                value={
                  hasPriceBounds
                    ? Math.min(maxDataPrice, Math.max(minDataPrice, Number(localMaxPrice) || maxDataPrice))
                    : minDataPrice
                }
                onChange={handleSliderChange}
                className="w-full accent-primary cursor-pointer disabled:opacity-50"
                aria-label="Max price slider"
              />
              <div className="flex justify-between text-[11px] text-muted mt-1 font-medium">
                <span>{formatPrice(minDataPrice)}</span>
                <span>{formatPrice(maxDataPrice)}</span>
              </div>
            </div>
          </div>
        </FilterDropdown>

        {/* On Sale (Simple Toggle / Checkbox, NOT a dropdown) */}
        <label
          className={`h-9 px-3.5 rounded-xl border inline-flex items-center gap-2 text-xs cursor-pointer select-none transition-all duration-150 whitespace-nowrap ${
            optimisticDeal
              ? 'border-primary/80 bg-brand-tint text-accent dark:border-primary/70 dark:bg-primary/15 dark:text-primary font-semibold shadow-sm'
              : 'border-border dark:border-border bg-surface dark:bg-surface text-main dark:text-main font-medium shadow-xs hover:border-primary/60 hover:bg-brand-tint/40 dark:hover:bg-surface-elevated hover:shadow-sm'
          }`}
        >
          <input
            type="checkbox"
            checked={optimisticDeal}
            onChange={(e) => {
              const next = e.target.checked;
              setOptimisticDeal(next);
              onToggleDeal(next);
            }}
            className="h-3.5 w-3.5 rounded border-control text-primary focus:ring-focus"
          />
          <Percent
            aria-hidden="true"
            className={`w-3.5 h-3.5 shrink-0 ${
              optimisticDeal ? 'text-accent dark:text-primary' : 'text-muted'
            }`}
          />
          <span>On Sale</span>
        </label>

        {/* Availability Dropdown */}
        <FilterDropdown
          id="availability"
          buttonRef={setTriggerRef('availability')}
          isOpen={openDropdown === 'availability'}
          isActive={inStockOnly}
          onToggle={() => toggleDropdown('availability')}
          panelClassName="w-56 p-2"
          label={
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full shrink-0 ${
                  inStockOnly ? 'bg-success' : 'bg-muted/40'
                }`}
              />
              <span>{inStockOnly ? 'In stock only' : 'Availability'}</span>
            </span>
          }
        >
          <div className="space-y-0.5 text-xs">
            <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
              Stock availability
            </div>
            <button
              type="button"
              onClick={() => {
                onToggleInStock(false);
                setOpenDropdown(null);
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                !inStockOnly
                  ? 'bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary font-semibold'
                  : 'text-main dark:text-main hover:bg-surface-soft dark:hover:bg-surface'
              }`}
            >
              <span>All (In &amp; Out of Stock)</span>
              {!inStockOnly && <Check className="w-3.5 h-3.5 shrink-0 text-accent dark:text-primary" />}
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleInStock(true);
                setOpenDropdown(null);
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                inStockOnly
                  ? 'bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary font-semibold'
                  : 'text-main dark:text-main hover:bg-surface-soft dark:hover:bg-surface'
              }`}
            >
              <span>In stock only</span>
              {inStockOnly && <Check className="w-3.5 h-3.5 shrink-0 text-accent dark:text-primary" />}
            </button>
          </div>
        </FilterDropdown>

        {/* Category Specifications Dropdown (only shown when active category exposes attribute facets) */}
        {activeCategory && specs.length > 0 && onSelectSpec && (
          <FilterDropdown
            id="specs"
            buttonRef={setTriggerRef('specs')}
            isOpen={openDropdown === 'specs'}
            isActive={activeSpecs.length > 0}
            onToggle={() => toggleDropdown('specs')}
            panelClassName="w-72 p-3.5"
            label={
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 shrink-0 ${
                    activeSpecs.length > 0 ? 'text-accent dark:text-primary' : 'text-muted'
                  }`}
                />
                <span>Specs</span>
                {activeSpecs.length > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-primary text-on-primary text-[10px] font-bold leading-none">
                    {activeSpecs.length}
                  </span>
                )}
              </span>
            }
          >
            <div className="max-h-72 overflow-y-auto space-y-2.5 pr-0.5 text-xs">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Specifications
              </div>
              {specs.map((spec) => {
                const currentValue = activeSpecs.find(([name]) => name === spec._id)?.[1] || '';
                return (
                  <label key={spec._id} className="block">
                    <span className="block text-[11px] font-medium text-muted mb-1">{spec._id}</span>
                    <select
                      value={currentValue}
                      onChange={(e) => onSelectSpec(spec._id, e.target.value)}
                      className="w-full h-8 px-2.5 rounded-xl border border-border dark:border-border bg-surface dark:bg-surface text-xs text-main dark:text-main focus:outline-none focus:border-primary"
                    >
                      <option value="">Any</option>
                      {[...spec.values].sort().map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          </FilterDropdown>
        )}
      </div>

      {facetsError && onRetryFacets && (
        <div role="alert" className="text-xs text-danger-ink flex items-center gap-2">
          <span>{facetsError}</span>
          <button type="button" onClick={onRetryFacets} className="underline font-medium">
            Try again
          </button>
        </div>
      )}
    </div>
  );
};
