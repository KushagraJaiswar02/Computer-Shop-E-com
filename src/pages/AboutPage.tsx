import React from 'react';
import { Link } from 'react-router-dom';
import { brandConfig } from '../config/brand';
import { businessConfig } from '../config/business';
import { ToBeAdded } from '../components/common/ToBeAdded';
import { useCategoryDirectory } from '../features/catalog/useCategoryDirectory';

export const AboutPage: React.FC = () => {
  const categories = useCategoryDirectory();
  return (
    <div className="min-h-[60vh] bg-surface-soft/70 py-10 dark:bg-surface/50 sm:py-14">
      <article className="shop-container content-prose space-y-6">
        <header>
          <span className="text-xs font-bold uppercase tracking-wider text-accent">About us</span>
          <h1 className="mt-1 text-2xl font-bold text-main sm:text-3xl">{brandConfig.shopName}</h1>
          <p className="mt-2 text-sm text-muted">{brandConfig.tagline}</p>
        </header>
        <section className="space-y-3 rounded-xl border border-border bg-surface p-5 text-sm leading-relaxed text-main">
          <p>{brandConfig.shopName} sells computer hardware online. You can compare parts, order and pay on this website, and follow each order from your account.</p>
          <p>{businessConfig.about || <ToBeAdded what="About the shop" />}</p>
        </section>
        {categories.length > 0 && (
          <section className="space-y-3 rounded-xl border border-border bg-surface p-5 text-sm">
            <h2 className="font-bold text-main">What we sell</h2>
            <ul className="flex flex-wrap gap-2">
              {categories.map(category => (
                <li key={category.slug}><Link to={category.href} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 py-2 text-xs font-semibold text-main hover:border-primary">{category.name}</Link></li>
              ))}
            </ul>
          </section>
        )}
        <section className="space-y-3 rounded-xl border border-border bg-surface p-5 text-sm text-main">
          <h2 className="font-bold">Can't find a part?</h2>
          <p>Send us an enquiry with the part you need, or ask a question from any product page.</p>
          <div className="flex flex-wrap gap-4">
            <Link to="/enquiry" className="inline-flex min-h-10 items-center font-semibold text-accent hover:underline">Send an enquiry</Link>
            <Link to="/contact" className="inline-flex min-h-10 items-center font-semibold text-accent hover:underline">Contact</Link>
          </div>
        </section>
      </article>
    </div>
  );
};
