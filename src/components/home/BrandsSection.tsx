import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { useBrandDirectory } from '../../features/brands/useBrandDirectory';
import './BrandsSection.css';

export const BrandsSection: React.FC = () => {
  const brands = useBrandDirectory();
  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const row = rail.current;
    if (!row) return;
    const update = () => setEdges({ start: row.scrollLeft <= 1, end: row.scrollLeft + row.clientWidth >= row.scrollWidth - 1 });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    row.addEventListener('scroll', update, { passive: true });
    return () => { observer.disconnect(); row.removeEventListener('scroll', update); };
  }, [brands.length]);

  const move = (direction: number) => {
    const row = rail.current;
    if (row) row.scrollBy({ left: direction * row.clientWidth * 0.8, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };

  return (
    <section className="border-b border-border/80 bg-surface-soft/50 py-6 dark:border-border/80 dark:bg-surface/35" aria-labelledby="home-brands-title">
      <div className="shop-container ">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="home-brands-title" className="text-lg font-bold text-main dark:text-main sm:text-xl">Shop by Brand</h2>
          <div className="flex items-center gap-3">
          <Link to="/brands" className="flex items-center gap-1 text-xs font-semibold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus dark:text-accent">All Brands<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link>
          {!(edges.start && edges.end) && <div className="brand-scroll-controls">
            <button type="button" aria-label="Previous brands" disabled={edges.start} onClick={() => move(-1)}><ChevronLeft size={16}/></button>
            <button type="button" aria-label="Next brands" disabled={edges.end} onClick={() => move(1)}><ChevronRight size={16}/></button>
          </div>}
          </div>
        </div>
        <div ref={rail} className="home-brand-rail">
          {brands.map(brand => (
            <Link key={brand.slug} to={`/shop?brand=${encodeURIComponent(brand.id)}`} aria-label={`Shop ${brand.name}`} className="home-brand-chip" style={{ color: brand.hoverColor }}>
              {brand.logo ? <span aria-hidden="true" className="home-brand-logo" dangerouslySetInnerHTML={{ __html: brand.logo }} /> : <span className="text-xs font-bold" style={{ color: `color-mix(in srgb, ${brand.hoverColor} 65%, black)` }}>{brand.name}</span>}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
};
