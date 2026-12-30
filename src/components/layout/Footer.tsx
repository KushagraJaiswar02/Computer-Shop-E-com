import { brandConfig } from '../../config/brand';
import { businessConfig } from '../../config/business';
import React from 'react';
import { Link } from 'react-router-dom';
import { useCategoryDirectory } from '../../features/catalog/useCategoryDirectory';

export const Footer: React.FC<{ homeBackground?: boolean }> = ({ homeBackground = false }) => {
  const categories = useCategoryDirectory();
  return (
  <footer className={`relative z-10 border-t border-border bg-surface text-xs text-muted`}>
    <div className="shop-container py-9 ">
      <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-3 sm:col-span-2">
          <Link to="/" className="inline-flex items-center gap-2">
            <img src={brandConfig.logoPath} alt={brandConfig.logoAlt} height={36} className="shop-mark" />
            <span className="text-base font-extrabold tracking-tight text-main">{brandConfig.shopName}</span>
          </Link>
          <p className="text-main font-medium">{brandConfig.tagline}</p>
          {businessConfig.address && <p className="max-w-sm whitespace-pre-line leading-relaxed text-muted">{businessConfig.address}</p>}
          {businessConfig.phone && <p>{businessConfig.phone}</p>}
          {businessConfig.email && <p className="break-all">{businessConfig.email}</p>}
          <p className="max-w-sm leading-relaxed text-muted">Questions about a part or an order? <Link to="/contact" className="font-semibold text-accent hover:underline">Contact us</Link>.</p>
        </div>

        <nav aria-label="Hardware categories">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-main">Hardware</h2>
          <ul className="space-y-2 text-muted">
            {categories.map(category => <li key={category.slug}><Link to={category.href} className="hover:text-main">{category.name}</Link></li>)}
            <li><Link to="/shop" className="hover:text-main">All products</Link></li>
          </ul>
        </nav>

        <nav aria-label="Customer links">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-main">Customer links</h2>
          <ul className="space-y-2 text-muted">
            <li><Link to="/enquiry" className="hover:text-main">Product enquiry</Link></li>
            <li><Link to="/account/orders" className="hover:text-main">Order history</Link></li>
            <li><Link to="/wishlist" className="hover:text-main">Wishlist</Link></li>
            <li><Link to="/compare" className="hover:text-main">Compare products</Link></li>
            <li><Link to="/about" className="hover:text-main">About us</Link></li>
            <li><Link to="/contact" className="hover:text-main">Contact</Link></li>
            <li><Link to="/policies" className="hover:text-main">Policies</Link></li>
          </ul>
        </nav>
      </div>

      <div className="mt-8 flex flex-col items-start justify-between gap-2 border-t border-border pt-5 text-[11px] text-muted sm:flex-row sm:items-center">
        <p>© {new Date().getFullYear()} {businessConfig.legalName || brandConfig.shopName}{businessConfig.gstin && ` · GSTIN ${businessConfig.gstin}`}</p>
        <p>Prices are in Indian rupees. Stock and price are confirmed at checkout.</p>
      </div>
    </div>
  </footer>
);
};
