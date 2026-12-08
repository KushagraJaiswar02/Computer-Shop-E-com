import React from 'react';
import { Info } from 'lucide-react';
import { Link } from 'react-router-dom';

export const ContactPage: React.FC = () => {

  return (
    <div className="min-h-screen bg-surface-soft/70 py-10 dark:bg-surface/50 sm:py-12">
      <article className="shop-container content-prose space-y-6 ">
        <header>
          <span className="text-xs font-sans font-bold uppercase tracking-wider text-accent dark:text-accent">Store contact</span>
          <h1 className="mt-1 text-2xl font-bold text-main dark:text-main sm:text-3xl">Contact the retailer</h1>
        </header>

        <div className="flex items-start gap-3 rounded-xl border border-primary bg-accent/10 p-4 text-sm text-main dark:border-border dark:bg-surface dark:text-main">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-accent dark:text-accent" />
          <p>Retailer support contact details are not configured. Use order history to check payment and refund status.</p>
        </div>

        <section className="rounded-xl border border-border bg-surface p-5">
          <p>There is no message form while the retailer support channel is unavailable.</p>
          <Link to="/account/orders" className="mr-4 underline">Check your order history</Link>
          <Link to="/policies" className="underline">Store information</Link>
        </section>
      </article>
    </div>
  );
};
