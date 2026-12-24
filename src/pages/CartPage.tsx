import { CartStatus } from '../features/cart/CartStatus';
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ShieldCheck, ShoppingBag, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatPrice } from '../lib/utils';
import { KeycapButton } from '../components/common/KeycapButton';
import { MotionList } from '../components/motion/MotionList';
import { CartItemRow } from '../features/cart/CartItemRow';
import { cartItemKey } from '../features/cart/cartUiUtils';

export const CartPage: React.FC = () => {
  const {
    cart,
    cartCount,
    savings,
    loading,
    error,
    signedIn,
    missing,
    wishlist,
    toggleWishlist,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    cartSubtotal,
  } = useStore();

  const moveToWishlist = async (id: string) => {
    if ((await removeFromCart(id)) && !wishlist.includes(id)) toggleWishlist(id);
  };

  const handleClearCart = () => {
    if (window.confirm('Clear all items from your shopping cart?')) {
      clearCart();
    }
  };

  return (
    <div className="cart-page min-h-screen bg-surface-soft/70 dark:bg-background py-6 sm:py-8">
      <div className="shop-container">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-6 border-b border-border dark:border-border">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-main dark:text-main">
              Shopping Cart
            </h1>
            <p className="text-xs sm:text-sm text-muted dark:text-muted mt-0.5">
              {cartCount > 0
                ? `${cartCount} ${cartCount === 1 ? 'item' : 'items'} · Review current prices and availability.`
                : 'Review current prices and availability.'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/shop"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-main hover:text-accent dark:text-main dark:hover:text-primary"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Continue Shopping</span>
            </Link>

            {(cart.length > 0 || missing.length > 0) && (
              <button
                type="button"
                onClick={handleClearCart}
                disabled={loading || !!error}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-danger-ink hover:bg-danger/10 hover:border-danger/40 disabled:opacity-50 dark:bg-surface transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear Cart</span>
              </button>
            )}
          </div>
        </div>

        <CartStatus />

        {cart.length === 0 ? (
          !loading &&
          !error &&
          signedIn &&
          !missing.length && (
            <div className="py-16 text-center bg-surface dark:bg-surface rounded-2xl border border-border dark:border-border p-8 shadow-xs max-w-xl mx-auto">
              <div className="w-14 h-14 rounded-2xl bg-surface-soft dark:bg-surface-elevated border border-border flex items-center justify-center mx-auto mb-4 text-muted">
                <ShoppingBag className="w-7 h-7" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold text-main dark:text-main mb-1.5">
                Your cart is currently empty
              </h2>
              <p className="text-xs sm:text-sm text-muted dark:text-muted max-w-sm mx-auto mb-6 leading-relaxed">
                Explore our selection of laptops, graphics cards, processors, and memory kits.
              </p>
              <Link to="/shop">
                <KeycapButton variant="primary">Browse Products</KeycapButton>
              </Link>
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Left Section: Cart Items */}
            <div className="lg:col-span-8 space-y-3.5">
              <MotionList
                items={cart}
                itemKey={cartItemKey}
                entranceId="cart-page"
                animateChanges
                className="space-y-3"
              >
                {(item) => (
                  <CartItemRow
                    detailed
                    busy={loading || !!error}
                    item={item}
                    stock={Math.min(99, item.product.stock)}
                    onQuantityChange={updateCartQuantity}
                    onRemove={removeFromCart}
                    onMoveToWishlist={moveToWishlist}
                  />
                )}
              </MotionList>
            </div>

            {/* Right Section: Sticky Order Summary */}
            <aside className="lg:col-span-4 lg:sticky lg:top-24">
              <div className="bg-surface dark:bg-surface rounded-2xl border border-border/90 dark:border-border p-5 sm:p-6 shadow-xs space-y-4">
                <h2 className="font-bold text-base text-main dark:text-main border-b border-border dark:border-border pb-3">
                  Order Summary
                </h2>

                <dl className="space-y-2.5 text-xs sm:text-sm">
                  <div className="flex justify-between text-muted dark:text-muted">
                    <dt>Hardware Subtotal</dt>
                    <dd className="font-sans font-semibold text-main dark:text-main price">
                      {formatPrice(cartSubtotal)}
                    </dd>
                  </div>

                  {savings > 0 && (
                    <div className="flex justify-between text-success-ink dark:text-success-ink font-medium">
                      <dt>Product savings</dt>
                      <dd className="font-sans font-semibold price">-{formatPrice(savings)}</dd>
                    </div>
                  )}

                  <div className="pt-3 border-t border-border dark:border-border flex justify-between items-baseline">
                    <dt className="text-sm font-bold text-main dark:text-main">Payable Total</dt>
                    <dd className="text-xl font-bold font-sans text-main dark:text-main price">
                      {formatPrice(cartSubtotal)}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-2.5 pt-1">
                  <Link to="/checkout" className="block">
                    <KeycapButton variant="primary" size="lg" className="w-full justify-center font-bold">
                      <span className="inline-flex items-center gap-2">
                        <span>Proceed to Checkout</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </span>
                    </KeycapButton>
                  </Link>

                  <Link
                    to="/shop"
                    className="flex min-h-10 items-center justify-center rounded-xl border border-border bg-surface-soft/60 text-xs font-semibold text-main hover:bg-surface-soft dark:border-border dark:bg-surface-elevated dark:text-main transition-colors"
                  >
                    Continue Shopping
                  </Link>
                </div>

                <div className="pt-2 border-t border-border/60 dark:border-border flex items-center gap-2 text-[11px] text-muted">
                  <ShieldCheck className="w-4 h-4 text-success-ink shrink-0" aria-hidden="true" />
                  <span>Stock and final pricing are verified at checkout.</span>
                </div>
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
};
