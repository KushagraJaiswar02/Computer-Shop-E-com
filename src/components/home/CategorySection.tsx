import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, PlugZap } from 'lucide-react';
import { useCategoryDirectory } from '../../features/catalog/useCategoryDirectory';
import './CategorySection.css';

// Homepage merchandising order. The directory owns the icons, counts and destinations.
const shortcuts = [
  { category: 'processors', label: 'Processor' },
  { category: 'motherboards', label: 'Motherboard' },
  { category: 'memory-ram', label: 'Memory (RAM)' },
  { category: 'graphics-cards', label: 'Graphics Card' },
  { category: 'storage-ssd', label: 'Storage & SSDs' },
  { category: 'peripherals', subcategory: 'power-supplies', label: 'Power Supply' },
  { category: 'laptops', label: 'Laptop' },
  { category: 'monitors', label: 'Monitor' },
  { category: 'peripherals', label: 'Accessories' },
];

export const CategorySection: React.FC<{ allCategoriesHref?: string }> = ({ allCategoriesHref = '/shop' }) => {
  const directory = useCategoryDirectory();

  return (
    <section className="home-categories border-b border-border bg-surface py-7 sm:py-9">
      <div className="shop-container">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="home-categories-title" className="text-xl font-bold text-main">Shop by Category</h2>
          <Link to={allCategoriesHref} className="flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
            All Categories <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <nav className="home-category-row" aria-labelledby="home-categories-title">
          {shortcuts.map(({ category: slug, subcategory, label }) => {
            const category = directory.find(entry => entry.slug === slug);
            if (!category) return null;
            const target = subcategory ? category.subcategories.find(sub => sub.slug === subcategory) : category;
            if (!target) return null;
            const Icon = subcategory ? PlugZap : category.icon;
            return (
              <Link key={target.href} to={target.href} className="home-category-link">
                <span className="home-category-icon"><Icon size={32} strokeWidth={1.5} aria-hidden="true" /></span>
                <span className="home-category-label">{label}</span>
                <span className="text-xs text-muted">{target.count} {target.count === 1 ? 'product' : 'products'}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </section>
  );
};
