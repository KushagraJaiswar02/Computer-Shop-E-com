import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from '../context/StoreContext';
import { CatalogStatus, useCatalogRequest, useProductPage, PageLinks } from '../features/catalog/useCatalog';
import { ShopHeader } from '../features/catalog/ShopHeader';
import { HorizontalFilterBar } from '../features/catalog/HorizontalFilterBar';
import { ActiveFilterChips } from '../features/catalog/ActiveFilterChips';
import { ProductGrid } from '../features/catalog/ProductGrid';
import { EmptyResultsState } from '../features/catalog/EmptyResultsState';
import { api } from '../services/api';
import type { Brand } from '../types';

const loadFacets = (category: string) =>
  api<{ min: number; max: number; brands: Pick<Brand, 'id' | 'name'>[]; specs: { _id: string; values: string[] }[] }>(
    `/api/catalog/facets?category=${encodeURIComponent(category)}`.replace(/\?category=$/, '') as `/api/${string}`
  );

export const ShopPage: React.FC = () => {
  const { categories, brands } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeCategory = searchParams.get('category') || '';
  const facets = useCatalogRequest(activeCategory, loadFacets);
  const minDataPrice = facets.data?.min ?? 0;
  const maxDataPrice = facets.data?.max ?? 0;
  const brandOptions = facets.data?.brands ?? brands;

  const specifications = useMemo(() => {
    try {
      const parsed = JSON.parse(searchParams.get('spec') || '[]');
      return Array.isArray(parsed)
        ? parsed.filter((v): v is [string, string] => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'string'))
        : [];
    } catch {
      return [];
    }
  }, [searchParams]);

  const filteredSpecs = useMemo(
    () =>
      (facets.data?.specs ?? []).filter(
        (s) => !/^model|part number|^mpn$|^sku$|additional specification/i.test(s._id)
      ),
    [facets.data?.specs]
  );

  const activeSubcategory = searchParams.get('subcategory') || '';
  const activeSearch = searchParams.get('q') || '';
  const isDealOnly = searchParams.get('deal') === 'true';
  const inStockOnly = searchParams.get('inStock') === 'true';
  const sortBy = searchParams.get('sort') || 'featured';

  // Multi-brand selection support from URL (e.g., ?brand=asus,msi)
  const rawBrand = searchParams.get('brand') || '';
  const activeBrands = useMemo(() => {
    if (!rawBrand) return [];
    return rawBrand.split(',').map((b) => b.trim()).filter(Boolean);
  }, [rawBrand]);

  // Price parameters parsed against data bounds
  const requestedMinPrice = searchParams.get('minPrice');
  const requestedMaxPrice = searchParams.get('maxPrice');

  const minPriceParam =
    requestedMinPrice !== null && !isNaN(Number(requestedMinPrice))
      ? Math.max(minDataPrice, Number(requestedMinPrice))
      : minDataPrice;

  const maxPriceParam =
    requestedMaxPrice !== null && !isNaN(Number(requestedMaxPrice))
      ? Math.min(maxDataPrice, Math.max(minPriceParam, Number(requestedMaxPrice)))
      : maxDataPrice;

  // Local price range state
  const [priceRange, setPriceRange] = useState<[number, number]>([minPriceParam, maxPriceParam]);

  useEffect(() => {
    setPriceRange([minPriceParam, maxPriceParam]);
  }, [minPriceParam, maxPriceParam]);

  // Update URL search parameters without full page reload
  const updateFilter = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    if (key === 'price') {
      next.delete('minPrice');
      next.delete('maxPrice');
    } else if (value === null || value === '' || (key === 'deal' && value === 'false') || (key === 'inStock' && value === 'false')) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setSearchParams(next);
  };

  // Toggle multi-select brand
  const handleToggleBrand = (brandId: string) => {
    const nextBrands = new Set(activeBrands);
    if (nextBrands.has(brandId)) nextBrands.delete(brandId);
    else nextBrands.add(brandId);
    updateFilter('brand', Array.from(nextBrands).join(',') || null);
  };

  // Select category and optional subcategory
  const handleSelectCategory = (categoryId: string | null, subcategoryId?: string | null) => {
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    if (!categoryId) {
      next.delete('category');
      next.delete('subcategory');
      next.delete('spec');
    } else {
      if (next.get('category') !== categoryId) {
        next.delete('spec');
      }
      next.set('category', categoryId);
      if (subcategoryId) next.set('subcategory', subcategoryId);
      else next.delete('subcategory');
    }
    setSearchParams(next);
  };

  // Price range change
  const handlePriceChange = (min: number, max: number) => {
    setPriceRange([min, max]);
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    if (min > minDataPrice) next.set('minPrice', min.toString());
    else next.delete('minPrice');

    if (max < maxDataPrice) next.set('maxPrice', max.toString());
    else next.delete('maxPrice');

    setSearchParams(next);
  };

  // Specification filter change
  const selectSpec = (name: string, value: string) => {
    const next = specifications.filter(([key]) => key !== name);
    if (value) next.push([name, value]);
    updateFilter('spec', next.length ? JSON.stringify(next) : null);
  };

  // Clear all filters
  const clearAllFilters = () => {
    setSearchParams(new URLSearchParams());
    setPriceRange([minDataPrice, maxDataPrice]);
  };

  // Clear search query specifically
  const clearSearch = () => {
    updateFilter('q', null);
  };

  // Remove specific filter from chip
  const handleRemoveFilter = (key: string, value?: string) => {
    if (key === 'brand' && value) {
      handleToggleBrand(value);
    } else if (key === 'category') {
      handleSelectCategory(null);
    } else if (key === 'spec' && value) {
      selectSpec(value, '');
    } else {
      updateFilter(key, null);
    }
  };

  const result = useProductPage(searchParams);
  const filteredProducts = result.data?.products ?? [];
  const total = result.data?.total ?? 0;

  return (
    <div className="min-h-screen bg-surface-soft/70 dark:bg-surface/50 py-4 sm:py-6">
      <div className="shop-container">
        {/* 1. Compact Header with Product Count & Sorting */}
        <ShopHeader
          totalCount={total}
          sortBy={sortBy}
          onSortChange={(val) => updateFilter('sort', val)}
        />

        {/* 2. Horizontal Floating Filter Bar */}
        <HorizontalFilterBar
          categories={categories}
          activeCategory={activeCategory}
          activeSubcategory={activeSubcategory}
          onSelectCategory={handleSelectCategory}
          brands={brandOptions}
          activeBrands={activeBrands}
          onToggleBrand={handleToggleBrand}
          onClearBrands={() => updateFilter('brand', null)}
          priceRange={priceRange}
          minDataPrice={minDataPrice}
          maxDataPrice={maxDataPrice}
          onPriceChange={handlePriceChange}
          isDealOnly={isDealOnly}
          onToggleDeal={(val) => updateFilter('deal', val ? 'true' : null)}
          inStockOnly={inStockOnly}
          onToggleInStock={(val) => updateFilter('inStock', val ? 'true' : null)}
          specs={filteredSpecs}
          activeSpecs={specifications}
          onSelectSpec={selectSpec}
          facetsError={facets.error}
          onRetryFacets={facets.retry}
        />

        {/* 3. Active Removable Filter Chips */}
        <ActiveFilterChips
          activeSearch={activeSearch}
          activeCategory={activeCategory}
          activeSubcategory={activeSubcategory}
          activeBrands={activeBrands}
          inStockOnly={inStockOnly}
          isDealOnly={isDealOnly}
          minPrice={priceRange[0]}
          maxPrice={priceRange[1]}
          minDataPrice={minDataPrice}
          maxDataPrice={maxDataPrice}
          specifications={specifications}
          categories={categories}
          brands={brandOptions}
          onRemoveFilter={handleRemoveFilter}
          onClearAll={clearAllFilters}
        />

        {/* 4. Full-Width Product Listing */}
        <section aria-label="Product results" className="min-w-0">
          {result.error || result.loading ? (
            <CatalogStatus {...result} />
          ) : filteredProducts.length > 0 ? (
            <ProductGrid products={filteredProducts} />
          ) : (
            <EmptyResultsState
              searchQuery={activeSearch}
              onClearSearch={clearSearch}
              onReset={clearAllFilters}
            />
          )}
          {result.data && <PageLinks {...result.data} />}
        </section>
      </div>
    </div>
  );
};
