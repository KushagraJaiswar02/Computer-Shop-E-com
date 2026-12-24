import React from 'react';
import { Link } from 'react-router-dom';
import {
  Heart,
  ShoppingBag,
  Scale,
  CheckCircle2,
  AlertTriangle,
  Minus,
  Plus,
  HelpCircle,
} from 'lucide-react';
import { Product } from '../../types';
import { useStore } from '../../context/StoreContext';
import { getBrandHref } from '../catalog/seriesUtils';
import { formatPrice } from '../../lib/utils';
import { KeycapButton } from '../../components/common/KeycapButton';
import { extractSpecChips } from '../catalog/specUtils';
import { ProductTrustStrip } from './ProductTrustStrip';

interface ProductInfoBoxProps {
  product: Product;
  priceBoxRef?: React.Ref<HTMLDivElement>;
  quantity: number;
  onQuantityChange: (qty: number) => void;
  onAddToCart: () => void;
  isSaved: boolean;
  onToggleWishlist: () => void;
  isCompared: boolean;
  onToggleCompare: () => void;
  onOpenEnquiry: () => void;
}

export const ProductInfoBox: React.FC<ProductInfoBoxProps> = ({
  product,
  priceBoxRef,
  quantity,
  onQuantityChange,
  onAddToCart,
  isSaved,
  onToggleWishlist,
  isCompared,
  onToggleCompare,
  onOpenEnquiry,
}) => {
  const isOutOfStock = product.stockStatus === 'out_of_stock' || product.stock <= 0;
  const { brands, compareList, loading } = useStore();
  const brand = brands.find((item) => item.id === product.brandId);
  const highlights = extractSpecChips(product, 'highlights');
  const compareDisabled = !isCompared && compareList.length >= 4;

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Brand Name (+ Series & SKU) */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-sans">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Link
            to={brand ? getBrandHref(brand) : '/brands'}
            className="font-bold text-accent dark:text-primary hover:underline uppercase tracking-wider"
          >
            {product.brandName}
          </Link>
          {product.series?.trim() && (
            <>
              <span className="text-muted">·</span>
              <Link
                to={brand ? getBrandHref(brand, product.series) : '/brands'}
                className="font-medium text-muted dark:text-main hover:text-accent dark:hover:text-primary hover:underline"
              >
                {product.series}
              </Link>
            </>
          )}
        </div>
        <span className="text-muted shrink-0 font-mono text-[11px]">
          SKU: <span className="text-main dark:text-main font-semibold">{product.sku}</span>
        </span>
      </div>

      {/* 2. Product Name */}
      <h1 className="text-xl sm:text-2xl lg:text-[1.65rem] font-bold text-main dark:text-main leading-snug tracking-tight">
        {product.name}
      </h1>

      {/* 3. Important Product Specifications as Small Tags */}
      {highlights.length > 0 && (
        <ul aria-label="Key specifications" className="flex flex-wrap gap-1.5">
          {highlights.map((highlight) => (
            <li
              key={highlight}
              className="rounded-md bg-surface dark:bg-surface-elevated border border-border/80 dark:border-border px-2.5 py-1 text-xs font-medium text-main dark:text-main"
            >
              {highlight}
            </li>
          ))}
        </ul>
      )}

      {/* 4. Product Description */}
      {product.shortDescription?.trim() && (
        <p className="text-xs sm:text-sm text-muted dark:text-muted leading-relaxed">
          {product.shortDescription}
        </p>
      )}

      {/* 5. Price, Original Price & Discount + 6. Stock Availability */}
      <div ref={priceBoxRef} className="pt-3 border-t border-border/80 dark:border-border space-y-2">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <span className="text-2xl sm:text-3xl font-bold font-sans text-main dark:text-main price">
            {formatPrice(product.price)}
          </span>
          {product.originalPrice && product.originalPrice > product.price && (
            <span className="text-sm sm:text-base font-sans text-muted line-through price">
              {formatPrice(product.originalPrice)}
            </span>
          )}
          {product.discountPercent && product.discountPercent > 0 && (
            <span className="text-xs font-sans font-bold text-success-ink bg-success/10 dark:bg-success/15 px-2 py-0.5 rounded-full">
              Save {product.discountPercent}%
            </span>
          )}
        </div>

        {/* 6. Stock Availability */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-medium">
            {!isOutOfStock && product.stockStatus === 'in_stock' ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-success-ink shrink-0" />
                <span className="text-success-ink dark:text-success-ink font-semibold">
                  In Stock ({product.stock} units available)
                </span>
              </>
            ) : !isOutOfStock && product.stockStatus === 'low_stock' ? (
              <>
                <AlertTriangle className="w-4 h-4 text-warning-ink shrink-0" />
                <span className="text-warning-ink dark:text-warning-ink font-semibold">
                  Low Stock — Only {product.stock} left
                </span>
              </>
            ) : (
              <span className="text-muted font-medium">
                {product.stockStatus === 'backorder'
                  ? 'Backorder · currently unavailable to add'
                  : 'Currently out of stock'}
              </span>
            )}
          </div>
          <span className="text-[11px] text-muted">Availability may change before checkout</span>
        </div>
      </div>

      {/* 7. Quantity Selector & 8. Prominent Add to Cart Button */}
      <div className="flex items-stretch gap-3 pt-1">
        <div className="flex items-center border border-border dark:border-border rounded-xl bg-surface dark:bg-surface shadow-xs">
          <button
            type="button"
            onClick={() => onQuantityChange(Math.max(1, quantity - 1))}
            disabled={isOutOfStock || quantity <= 1}
            className="min-h-11 min-w-10 px-2.5 text-muted hover:text-main dark:text-main disabled:opacity-40 transition-colors"
            aria-label="Decrease quantity"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="min-w-8 text-center text-sm font-sans font-bold text-main dark:text-main">
            {quantity}
          </span>
          <button
            type="button"
            onClick={() => onQuantityChange(Math.min(product.stock, quantity + 1))}
            disabled={isOutOfStock || quantity >= Math.min(99, product.stock)}
            className="min-h-11 min-w-10 px-2.5 text-muted hover:text-main dark:text-main disabled:opacity-40 transition-colors"
            aria-label="Increase quantity"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <KeycapButton
          variant="primary"
          size="md"
          disabled={isOutOfStock || loading}
          onClick={onAddToCart}
          className="min-h-11 flex-1 justify-center px-4 py-3 text-sm font-bold shadow-sm"
        >
          <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <ShoppingBag aria-hidden="true" className="w-4 h-4" />
            {isOutOfStock ? (
              'Out of stock'
            ) : (
              <>
                Add to Cart <span className="whitespace-nowrap">• {formatPrice(product.price * quantity)}</span>
              </>
            )}
          </span>
        </KeycapButton>
      </div>

      {/* 9. Wishlist & Compare Buttons */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onToggleWishlist}
          aria-pressed={isSaved}
          title={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
          className={`min-h-10 flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-xl border transition-colors ${
            isSaved
              ? 'bg-danger/10 border-danger text-danger-ink dark:bg-danger/15 dark:border-danger dark:text-danger-ink'
              : 'bg-surface dark:bg-surface border-border dark:border-border text-main dark:text-main hover:bg-surface-soft dark:hover:bg-surface-elevated'
          }`}
        >
          <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-danger-ink text-danger-ink' : ''}`} />
          <span>{isSaved ? 'In Wishlist' : 'Wishlist'}</span>
        </button>

        <span className="flex" title={compareDisabled ? 'Comparison limit reached (max 4 products)' : undefined}>
          <button
            type="button"
            onClick={onToggleCompare}
            disabled={compareDisabled}
            aria-pressed={isCompared}
            title={isCompared ? 'Remove from comparison' : 'Add to comparison'}
            className={`min-h-10 w-full flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-xl border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              isCompared
                ? 'bg-brand-tint border-primary text-accent dark:bg-primary/15 dark:border-primary dark:text-primary'
                : 'bg-surface dark:bg-surface border-border dark:border-border text-main dark:text-main hover:bg-surface-soft dark:hover:bg-surface-elevated'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            <span>{isCompared ? 'Compared' : 'Compare'}</span>
          </button>
        </span>
      </div>

      {/* 10. Ask Tech Option */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={onOpenEnquiry}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent dark:text-primary hover:underline py-1"
        >
          <HelpCircle className="w-4 h-4 shrink-0" />
          <span>Ask Tech — Questions or compatibility check?</span>
        </button>
      </div>

      {/* Store Trust Strip */}
      <div className="pt-2 border-t border-border/70 dark:border-border">
        <ProductTrustStrip />
      </div>
    </div>
  );
};
