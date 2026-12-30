import React from 'react';
import { Link } from 'react-router-dom';
import { brandConfig } from '../config/brand';
import { businessConfig } from '../config/business';
import { ToBeAdded } from '../components/common/ToBeAdded';

export const ContactPage: React.FC = () => {
  const { phone, email, address, openingHours } = businessConfig;
  const rows: [string, React.ReactNode][] = [
    ['Phone', phone ? <a className="text-accent hover:underline" href={`tel:${phone.replace(/[^+\d]/g, '')}`}>{phone}</a> : <ToBeAdded what="Phone number" />],
    ['Email', email ? <a className="break-all text-accent hover:underline" href={`mailto:${email}`}>{email}</a> : <ToBeAdded what="Email address" />],
    ['Address', address ? <span className="whitespace-pre-line">{address}</span> : <ToBeAdded what="Shop address" />],
    ['Opening hours', openingHours ? <span className="whitespace-pre-line">{openingHours}</span> : <ToBeAdded what="Opening hours" />],
  ];
  return (
    <div className="min-h-screen bg-surface-soft/70 py-10 dark:bg-surface/50 sm:py-12">
      <article className="shop-container content-prose space-y-6">
        <header>
          <span className="text-xs font-bold uppercase tracking-wider text-accent">Contact</span>
          <h1 className="mt-1 text-2xl font-bold text-main sm:text-3xl">Contact {brandConfig.shopName}</h1>
        </header>
        <section className="rounded-xl border border-border bg-surface p-5 text-sm">
          <h2 className="font-bold text-main">Shop details</h2>
          <dl className="mt-3 divide-y divide-border">
            {rows.map(([label, value]) => (
              <div key={label} className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr]"><dt className="font-semibold text-muted">{label}</dt><dd className="text-main">{value}</dd></div>
            ))}
          </dl>
        </section>
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="space-y-2 rounded-xl border border-border bg-surface p-5 text-sm text-main">
            <h2 className="font-bold">Ask about a product</h2>
            <p>Use the enquiry form, or open a product and choose its question button. Enquiries go straight to the shop.</p>
            <Link to="/enquiry" className="inline-flex min-h-10 items-center font-semibold text-accent hover:underline">Send an enquiry</Link>
          </section>
          <section className="space-y-2 rounded-xl border border-border bg-surface p-5 text-sm text-main">
            <h2 className="font-bold">Check an order</h2>
            <p>Payment, delivery and refund status are shown with each order in your account.</p>
            <Link to="/account/orders" className="inline-flex min-h-10 items-center font-semibold text-accent hover:underline">My orders</Link>
          </section>
        </div>
      </article>
    </div>
  );
};
