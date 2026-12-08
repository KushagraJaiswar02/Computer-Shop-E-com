import { CatalogStatus, useCatalogRequest, useProductPage, PageLinks } from '../features/catalog/useCatalog';
import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from '../context/StoreContext';

import { ShopHeader } from '../features/catalog/ShopHeader';
import { api } from '../services/api';
import type { Brand } from '../types';
import { ActiveFilterChips } from '../features/catalog/ActiveFilterChips';
import { FilterSidebar } from '../features/catalog/FilterSidebar';
import { MobileFilterDrawer } from '../features/catalog/MobileFilterDrawer';
import { ProductGrid } from '../features/catalog/ProductGrid';
import { EmptyResultsState } from '../features/catalog/EmptyResultsState';



const loadFacets = (category:string) => api<{min:number;max:number;brands:Pick<Brand,'id'|'name'>[];specs:{_id:string;values:string[]}[]}>(`/api/catalog/facets?category=${encodeURIComponent(category)}`.replace(/\?category=$/,'') as `/api/${string}`);

export const ShopPage: React.FC = () => {
  const { products, categories, brands } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeCategory = searchParams.get('category') || '';
  const facets = useCatalogRequest(activeCategory, loadFacets);
  const minDataPrice = facets.data?.min ?? 0;
  const maxDataPrice = facets.data?.max ?? 0;
  const brandOptions = facets.data?.brands ?? brands;
  const specifications = useMemo(() => {
    try {
      const parsed = JSON.parse(searchParams.get('spec') || '[]');
      return Array.isArray(parsed) ? parsed.filter((v): v is [string,string] => Array.isArray(v) && v.length===2 && v.every(x=>typeof x==='string')) : [];
    } catch { return []; }
  }, [searchParams]);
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

  const minPriceParam = requestedMinPrice !== null && !isNaN(Number(requestedMinPrice))
    ? Math.max(minDataPrice, Number(requestedMinPrice))
    : minDataPrice;

  const maxPriceParam = requestedMaxPrice !== null && !isNaN(Number(requestedMaxPrice))
    ? Math.min(maxDataPrice, Math.max(minPriceParam, Number(requestedMaxPrice)))
    : maxDataPrice;

  // Local price range state
  const [priceRange, setPriceRange] = useState<[number, number]>([minPriceParam, maxPriceParam]);

  useEffect(() => {
    setPriceRange([minPriceParam, maxPriceParam]);
  }, [minPriceParam, maxPriceParam]);

  // Mobile drawer state
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);

  // Update URL search parameters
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

  // Select category chip
  const handleSelectCategory = (categoryId: string | null) => {
    const next = new URLSearchParams(searchParams);
    next.delete('page');
    next.delete('spec');
    if (!categoryId) {
      next.delete('category');
      next.delete('subcategory');
    } else {
      next.set('category', categoryId);
      next.delete('subcategory');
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
    } else if (key === 'category') { handleSelectCategory(null); } else {
      updateFilter(key, null);
    }
  };

  // Calculate active filter count
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (activeCategory) count++;
    if (activeSubcategory) count++;
    count += activeBrands.length;
    if (isDealOnly) count++;
    if (inStockOnly) count++;
    if (priceRange[0] > minDataPrice || priceRange[1] < maxDataPrice) count++;
    if (activeSearch) count++;
    return count;
  }, [
    activeCategory,
    activeSubcategory,
    activeBrands.length,
    isDealOnly,
    inStockOnly,
    priceRange,
    minDataPrice,
    maxDataPrice,
    activeSearch,
  ]);

  const result = useProductPage(searchParams);
  const filteredProducts = result.data?.products ?? [];
  const total = result.data?.total ?? 0;

  const selectSpec = (name:string,value:string) => {
    const next = specifications.filter(([key])=>key!==name);
    if (value) next.push([name,value]);
    updateFilter('spec',next.length ? JSON.stringify(next) : null);
  };
  const extraFilters = <>
    <label className="flex items-center gap-2"><input type="checkbox" checked={isDealOnly} onChange={e=>updateFilter('deal',e.target.checked?'true':null)}/>Deals only</label>
    <details open className="catalog-fold"><summary>Category</summary><select aria-label="Category" value={activeCategory} onChange={e=>handleSelectCategory(e.target.value)}>
      <option value="">All categories</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></details>
    {!!facets.data?.specs.length && <details key={activeCategory} className="catalog-fold" open={specifications.length>0}><summary>Specifications</summary>
      {facets.data.specs.filter(s=>!/^model|part number|^mpn$|^sku$|additional specification/i.test(s._id)).map(spec=><label key={spec._id}>{spec._id}<select value={specifications.find(([name])=>name===spec._id)?.[1] || ''} onChange={e=>selectSpec(spec._id,e.target.value)}><option value="">Any</option>{[...spec.values].sort().map(v=><option key={v}>{v}</option>)}</select></label>)}</details>}
    {facets.error && <CatalogStatus error={facets.error} retry={facets.retry}/>}
  </>;
  return (
    <div className="min-h-screen bg-surface-soft/70 dark:bg-surface/50 py-5 sm:py-7">
      <div className="shop-container ">
        {/* 1. Compact Header */}
        <ShopHeader
          totalCount={total}
          sortBy={sortBy}
          onSortChange={(val) => updateFilter('sort', val)}
          activeFilterCount={activeFilterCount + specifications.length}
          onOpenMobileFilters={() => setIsMobileFiltersOpen(true)}
        />

        {/* Catalog Main Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-4 xl:grid-cols-5 gap-6 sm:gap-7 items-start">
          {/* 3. Desktop Left Sidebar Filters */}
          <aside className="hidden lg:block lg:col-span-1 bg-surface dark:bg-surface p-4 rounded-xl border border-border dark:border-border shadow-xs sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto">
            <FilterSidebar extraFilters={extraFilters}
              brands={brandOptions}
              products={products}
              activeBrands={activeBrands}
              onToggleBrand={handleToggleBrand}
              inStockOnly={inStockOnly}
              onToggleInStock={(val) => updateFilter('inStock', val ? 'true' : null)}
              priceRange={priceRange}
              minDataPrice={minDataPrice}
              maxDataPrice={maxDataPrice}
              onPriceChange={handlePriceChange}
              onClearAll={clearAllFilters}
              activeFilterCount={activeFilterCount + specifications.length}
            />
          </aside>

          {/* Product Grid Area */}
          <section aria-label="Product results" className="lg:col-span-3 xl:col-span-4 min-w-0">
            {/* Active Filter Chips */}
            {specifications.length>0 && <div className="flex flex-wrap gap-2 mb-3">{specifications.map(([k,v])=><button className="rounded-full bg-surface border border-border px-3 py-1 text-xs" key={k} onClick={()=>selectSpec(k,'')}>{k}: {v} ×</button>)}</div>}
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
              categories={categories}
              brands={brandOptions}
              onRemoveFilter={handleRemoveFilter}
              onClearAll={clearAllFilters}
            />

            {/* Products Grid or Empty State */}
            {result.error || result.loading ? <CatalogStatus {...result} /> : filteredProducts.length > 0 ? (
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

      {/* 3. Mobile Filters Bottom Drawer Sheet */}
      <MobileFilterDrawer extraFilters={extraFilters}
        isOpen={isMobileFiltersOpen}
        onClose={() => setIsMobileFiltersOpen(false)}
        brands={brandOptions}
        products={products}
        activeBrands={activeBrands}
        onToggleBrand={handleToggleBrand}
        inStockOnly={inStockOnly}
        onToggleInStock={(val) => updateFilter('inStock', val ? 'true' : null)}
        priceRange={priceRange}
        minDataPrice={minDataPrice}
        maxDataPrice={maxDataPrice}
        onPriceChange={handlePriceChange}
        onClearAll={clearAllFilters}
        activeFilterCount={activeFilterCount + specifications.length}
        totalFilteredCount={total}
      />
    </div>
  );
};
