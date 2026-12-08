import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../product/ProductCard';
import { CatalogStatus, useProductPage } from '../../features/catalog/useCatalog';

export const BestsellersSection: React.FC = () => {
  const { homepageConfig } = useStore();
  const result = useProductPage(new URLSearchParams({ sort: 'featured', limit: '24' }));
  const offset = homepageConfig.sections.find(section => section.id === 'bestsellers')?.itemLimit || 4;
  const displayProducts = result.data?.products.slice(8, 8 + offset) ?? [];

  if (result.loading || result.error) return <section className="border-b border-border/80 bg-surface-soft/50 py-7"><div className="shop-container"><h2 className="text-lg font-bold sm:text-xl">Popular Hardware · Demo Picks</h2><CatalogStatus {...result} /></div></section>;
  if (displayProducts.length === 0) return null;

  return (
    <section className="border-b border-border/80 bg-surface-soft/50 py-7 transition-colors dark:border-border/80 dark:bg-surface/35 sm:py-9">
      <div className="shop-container ">
        <div className="mb-4 flex items-center justify-between gap-4 sm:mb-5">
          <div>
            <h2 className="text-lg font-bold text-main dark:text-main sm:text-xl">
              Popular Hardware · Demo Picks
            </h2>
            <p className="text-xs text-muted dark:text-muted mt-0.5">
              Selected examples from this demo catalog; not based on live sales.
            </p>
          </div>
          <Link
            to="/shop?sort=featured"
            className="text-xs font-semibold text-accent dark:text-accent hover:underline flex items-center gap-1"
          >
            <span>Browse Demo Picks</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {displayProducts.map(product => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </div>
    </section>
  );
};
