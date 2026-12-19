import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../product/ProductCard';
import { CatalogStatus, useProductPage } from '../../features/catalog/useCatalog';

export const FeaturedSection: React.FC = () => {
  const { homepageConfig } = useStore();
  const sectionConfig = homepageConfig.sections.find((s) => s.id === 'featured_products');
  const limit = sectionConfig?.itemLimit || 8;
  const result = useProductPage(new URLSearchParams({ sort: 'featured', limit: String(Math.max(limit, 12)) }));
  const catalogProducts = result.data?.products ?? [];
  const featuredIds = homepageConfig.featuredProductIds || [];

  const prioritized = catalogProducts.filter(
    (product) => featuredIds.includes(product.id) || product.isFeatured
  );
  const pickedIds = new Set(prioritized.map((product) => product.id));
  const fallback = catalogProducts.filter((product) => !pickedIds.has(product.id));
  const displayProducts = [...prioritized, ...fallback].slice(0, limit);

  return (
    <section className="border-b border-border/80 bg-surface-soft/50 py-7 transition-colors dark:border-border/80 dark:bg-surface/35 sm:py-9">
      <div className="shop-container ">
        <div className="mb-4 flex items-center justify-between gap-4 sm:mb-5">
          <div>
            <h2 className="text-lg font-bold text-main dark:text-main sm:text-xl">
              Discover hardware
            </h2>
            <p className="text-xs text-muted dark:text-muted mt-0.5">
              Featured products from the current catalogue
            </p>
          </div>
          <Link
            to="/shop?sort=featured"
            className="text-xs font-semibold text-accent dark:text-accent hover:underline flex items-center gap-1"
          >
            <span>Browse featured order</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {(result.loading || result.error) ? (
          <CatalogStatus {...result} />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
              {displayProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            {displayProducts.length === 0 && (
              <p className="py-5 text-sm text-muted">No featured products are available yet.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
};
