import { CartStatus } from '../features/cart/CartStatus';
import React from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../lib/utils';
import { KeycapButton } from '../components/common/KeycapButton';
import { MotionList } from '../components/motion/MotionList';
import { CartItemRow } from '../features/cart/CartItemRow';
import { cartItemKey } from '../features/cart/cartUiUtils';

export const CartPage: React.FC = () => {
  const { cart, savings, loading, error, signedIn, missing, wishlist, toggleWishlist, updateCartQuantity, removeFromCart, clearCart, cartSubtotal } = useStore();
  const moveToWishlist = async (id: string) => { if (await removeFromCart(id) && !wishlist.includes(id)) toggleWishlist(id); };
  return (
    <div className="cart-page min-h-screen bg-surface-soft/70 dark:bg-surface/50 py-6 sm:py-8">
      <div className="shop-container ">
        <div className="flex items-center justify-between pb-4 mb-6 border-b border-border dark:border-border">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-main dark:text-main">
              Shopping Cart
            </h1>
            <p className="text-xs sm:text-sm text-muted dark:text-muted mt-0.5">
              Review current prices and availability.
            </p>
          </div>

          {(cart.length > 0 || missing.length > 0) && (
            <button
              onClick={clearCart}
              disabled={loading || !!error}
              className="min-h-10 shrink-0 text-xs text-danger-ink hover:text-danger-ink dark:text-danger-ink font-medium"
            >
              Clear Cart
            </button>
          )}
        </div>

        <CartStatus />
        {cart.length === 0 ? (!loading && !error && signedIn && !missing.length &&
          <div className="py-16 text-center bg-surface dark:bg-surface rounded-xl border border-border dark:border-border p-8 shadow-xs">
            <div className="w-14 h-14 rounded-full bg-surface-soft dark:bg-surface-elevated flex items-center justify-center mx-auto mb-3 text-muted">
              <ShoppingBag className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-main dark:text-main mb-1">
              Your cart is currently empty
            </h3>
            <p className="text-xs sm:text-sm text-muted dark:text-muted max-w-sm mx-auto mb-5">
              Explore our selection of laptops, graphics cards, processors, and memory.
            </p>
            <Link to="/shop">
              <KeycapButton variant="primary">Shop Hardware Catalog</KeycapButton>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
            {/* Left Items Table */}
            <div className="lg:col-span-8 space-y-4">
              <MotionList items={cart} itemKey={cartItemKey} entranceId="cart-page" animateChanges className="space-y-3">
                {item => <CartItemRow busy={loading || !!error} item={item} stock={Math.min(99,item.product.stock)} onQuantityChange={updateCartQuantity} onRemove={removeFromCart} onMoveToWishlist={moveToWishlist} />}
              </MotionList>
            </div>

            {/* Cart summary */}
            <div className="lg:col-span-4 space-y-4">
              <div className="bg-surface dark:bg-surface rounded-xl border border-border dark:border-border p-5 shadow-xs space-y-4">
                <h3 className="font-bold text-base text-main dark:text-main border-b border-border dark:border-border pb-3">
                  Order Summary
                </h3>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between text-muted dark:text-muted">
                    <span>Hardware Subtotal</span>
                    <span className="font-sans font-semibold text-main dark:text-main price">
                      {formatPrice(cartSubtotal)}
                    </span>
                  </div>

                  <div className="flex justify-between text-success-ink dark:text-success-ink">
                    <span>Product savings</span><span className="font-sans price">{formatPrice(savings)}</span>
                  </div>
                  <Link className="block rounded bg-accent p-3 text-center font-semibold text-white" to="/checkout">Review checkout</Link>

                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
