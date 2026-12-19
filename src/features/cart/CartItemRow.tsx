import React from 'react';
import { Heart, Minus, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CartItem } from '../../types';
import { formatPrice } from '../../lib/utils';
import { ProductImage } from '../../components/common/ProductImage';

interface CartItemRowProps {
  item: CartItem;
  stock: number;
  onQuantityChange: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
  onMoveToWishlist: (productId: string) => void;
  onNavigate?: () => void;
  busy?: boolean;
  detailed?: boolean;
}

export const CartItemRow: React.FC<CartItemRowProps> = ({
  item,
  stock,
  onQuantityChange,
  onRemove,
  onMoveToWishlist,
  onNavigate,
  busy,
  detailed = false,
}) => {
  const hasOriginal =
    item.product.originalPrice !== undefined && item.product.originalPrice > item.unitPrice;
  const lineOriginal = hasOriginal ? (item.product.originalPrice ?? 0) * item.quantity : 0;

  return (
    <article className="cart-item-row rounded-2xl border border-border/90 bg-surface p-3.5 sm:p-4 shadow-xs dark:border-border dark:bg-surface transition-colors">
      <div className="flex gap-3.5">
        <Link
          to={`/product/${item.product.slug}`}
          onClick={onNavigate}
          className={`${
            detailed ? 'h-20 w-20 sm:h-24 sm:w-24' : 'h-16 w-16'
          } shrink-0 rounded-xl border border-border/60 bg-surface-soft/70 p-1.5 flex items-center justify-center overflow-hidden dark:border-border dark:bg-surface-elevated`}
        >
          <ProductImage
            src={item.product.images[0]}
            alt={item.product.name}
            className="h-full w-full object-contain"
          />
        </Link>

        <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted dark:text-muted">
                {item.product.brandName}
                {item.product.series?.trim() ? ` · ${item.product.series.trim()}` : ''}
              </p>
              <Link
                to={`/product/${item.product.slug}`}
                onClick={onNavigate}
                className="mt-0.5 line-clamp-2 text-xs sm:text-sm font-semibold leading-snug text-main hover:text-accent dark:text-main dark:hover:text-primary"
              >
                {item.product.name}
              </Link>
              {detailed && (
                <p className="mt-1 text-[11px] font-medium">
                  {stock > 0 ? (
                    <span className="text-success-ink">In stock ({stock} available)</span>
                  ) : (
                    <span className="text-danger-ink">Out of stock</span>
                  )}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => onRemove(item.product.id)}
              className="cart-row-control h-9 w-9 shrink-0 rounded-lg text-muted hover:bg-danger/10 hover:text-danger-ink dark:hover:text-danger-ink transition-colors"
              aria-label={`Remove ${item.product.name} from cart`}
              title="Remove item"
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="inline-flex items-center rounded-xl border border-border bg-surface-soft/50 dark:border-border dark:bg-surface-elevated">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  item.quantity <= 1
                    ? onRemove(item.product.id)
                    : onQuantityChange(item.product.id, item.quantity - 1)
                }
                aria-label={`Decrease quantity of ${item.product.name}`}
                className="cart-row-control h-9 w-9 text-muted hover:text-main"
              >
                <Minus aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-7 text-center text-xs font-bold font-sans text-main dark:text-main">
                {item.quantity}
              </span>
              <button
                type="button"
                onClick={() => onQuantityChange(item.product.id, item.quantity + 1)}
                disabled={busy || item.quantity >= stock}
                aria-label={`Increase quantity of ${item.product.name}`}
                className="cart-row-control h-9 w-9 text-muted hover:text-main disabled:opacity-40"
              >
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="text-right">
              <span className="block whitespace-nowrap text-sm font-bold font-sans text-main dark:text-main price">
                {formatPrice(item.lineTotal ?? 0)}
              </span>
              {hasOriginal && (
                <span className="block whitespace-nowrap text-[11px] font-sans text-muted line-through price">
                  {formatPrice(lineOriginal)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {item.quantity > stock && (
        <p role="status" className="mt-2.5 text-xs text-warning-ink dark:text-warning-ink font-medium">
          {stock === 0
            ? 'Currently out of stock. Remove this item or move it to your wishlist.'
            : `Only ${stock} available. Reduce the quantity before checkout.`}
        </p>
      )}

      <div className="mt-2.5 pt-2 border-t border-border/60 dark:border-border flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onMoveToWishlist(item.product.id)}
          className="cart-row-control inline-flex items-center gap-1.5 px-1.5 py-1 text-xs font-medium text-muted hover:text-accent dark:text-main dark:hover:text-primary transition-colors"
          aria-label={`Move ${item.product.name} to wishlist`}
        >
          <Heart aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Move to wishlist</span>
        </button>
      </div>
    </article>
  );
};
