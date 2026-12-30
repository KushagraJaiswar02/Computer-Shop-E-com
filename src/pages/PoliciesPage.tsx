import React from 'react';
import { Link } from 'react-router-dom';
import { brandConfig } from '../config/brand';
import { businessConfig } from '../config/business';
import { ToBeAdded } from '../components/common/ToBeAdded';

// "How it works" describes what this website does today. The shop's own terms come from src/config/business.ts.
const sections: { id: keyof typeof businessConfig.policies; title: string; works: string[] }[] = [
  { id: 'shipping', title: 'Shipping and delivery', works: ['The status of every order is shown in your account. We email you when it is dispatched, shipped and delivered.'] },
  { id: 'returns', title: 'Cancellations, returns and refunds', works: [
    'You can cancel an order from your account until it is dispatched. If it was paid, a full refund to the original payment method starts automatically.',
    'If a payment arrives after its order has expired, it is refunded in full automatically.'] },
  { id: 'warranty', title: 'Warranty', works: [] },
  { id: 'privacy', title: 'Privacy', works: [
    'We store your name, email address, delivery details, orders and enquiries so that we can run your account and fulfil your orders. Passwords are stored in a form that cannot be read back.',
    'Payments are handled by Razorpay. Card numbers and bank details are entered with Razorpay and never reach this website.',
    'At checkout, your PIN code is sent to postalpincode.in to fill in your city and state.'] },
  { id: 'terms', title: 'Orders and prices', works: [
    'Prices are in Indian rupees. The price and stock are checked again when you place an order.',
    'Items are held for 15 minutes while you pay. If payment is not completed, the order expires and the items go back on sale.'] },
];

export const PoliciesPage: React.FC = () => (
  <div className="min-h-screen bg-surface-soft/70 py-10 dark:bg-surface/50 sm:py-12">
    <article className="shop-container content-prose space-y-6">
      <header>
        <span className="text-xs font-bold uppercase tracking-wider text-accent">Store information</span>
        <h1 className="mt-1 text-2xl font-bold text-main sm:text-3xl">Policies</h1>
        <nav aria-label="Policies" className="mt-3 flex flex-wrap gap-x-4 text-sm">
          {sections.map(section => <a key={section.id} href={`#${section.id}`} className="inline-flex min-h-10 items-center font-semibold text-accent hover:underline">{section.title}</a>)}
        </nav>
      </header>
      {sections.map(section => (
        <section key={section.id} id={section.id} className="scroll-mt-28 space-y-3 rounded-xl border border-border bg-surface p-5 text-sm leading-relaxed text-main">
          <h2 className="text-base font-bold">{section.title}</h2>
          {section.works.map(text => <p key={text}>{text}</p>)}
          {businessConfig.policies[section.id].length
            ? businessConfig.policies[section.id].map(text => <p key={text}>{text}</p>)
            : <p><ToBeAdded what={`${section.title} terms`} /></p>}
        </section>
      ))}
      <section className="space-y-2 rounded-xl border border-border bg-surface p-5 text-sm text-main">
        <h2 className="text-base font-bold">Seller</h2>
        <p>{brandConfig.shopName} · {businessConfig.legalName || <ToBeAdded what="Registered business name" />}</p>
        <p>GSTIN: {businessConfig.gstin || <ToBeAdded what="GSTIN" />}</p>
        <Link to="/contact" className="inline-flex min-h-10 items-center font-semibold text-accent hover:underline">Contact us</Link>
      </section>
    </article>
  </div>
);
