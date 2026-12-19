import { CartStatus } from './CartStatus';
import React, { useCallback, useRef } from 'react';
import { ArrowRight, ShoppingBag, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../context/StoreContext';
import { formatPrice } from '../../lib/utils';
import { KeycapButton } from '../../components/common/KeycapButton';
import { KeyBadge } from '../../components/common/KeyBadge';
import { MotionList } from '../../components/motion/MotionList';
import { CartItemRow } from './CartItemRow';
import { cartItemKey } from './cartUiUtils';
import { useDrawerFocus, useDrawerPresence } from './useDrawerFocus';

export const CartDrawer: React.FC = () => {
  const {
    isCartOpen,
    setIsCartOpen,
    cart,
    savings,
    loading,
    error,
    signedIn,
    missing,
    wishlist,
    toggleWishlist,
    updateCartQuantity,
    removeFromCart,
    cartSubtotal,
    cartCount,
  } = useStore();
  const navigate = useNavigate();
  const present = useDrawerPresence(isCartOpen);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setIsCartOpen(false), [setIsCartOpen]);
  useDrawerFocus(present, panel, close);

  if (!present) return null;

  const moveToWishlist = async (id: string) => {
    if ((await removeFromCart(id)) && !wishlist.includes(id)) toggleWishlist(id);
  };

  const empty = (
    <div className="flex min-h-64 flex-col items-center justify-center p-6 text-center">
      <div className="w-12 h-12 rounded-2xl bg-surface-soft dark:bg-surface-elevated border border-border flex items-center justify-center text-muted mb-3">
        <ShoppingBag aria-hidden="true" className="h-6 w-6" />
      </div>
      <h3 className="text-base font-bold text-main dark:text-main">Your cart is empty</h3>
      <p className="my-2.5 text-xs text-muted dark:text-muted max-w-xs leading-relaxed">
        Explore our selection of laptops, graphics cards, processors, and memory.
      </p>
      <KeycapButton
        variant="primary"
        onClick={() => {
          close();
          navigate('/shop');
        }}
      >
        Browse Hardware Catalog
      </KeycapButton>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      <div
        aria-hidden="true"
        data-open={isCartOpen}
        className="drawer-backdrop absolute inset-0 bg-overlay/60 backdrop-blur-xs"
        onClick={close}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-drawer-title"
        tabIndex={-1}
        data-open={isCartOpen}
        className="drawer-panel fixed inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-border bg-surface-soft/50 shadow-2xl dark:border-border dark:bg-surface"
      >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface p-4 dark:border-border dark:bg-surface">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary flex items-center justify-center">
              <ShoppingBag aria-hidden="true" className="h-4 w-4" />
            </span>
            <div>
              <h2 id="cart-drawer-title" className="text-base font-bold text-main dark:text-main">
                Shopping Cart
              </h2>
              <p className="text-xs text-muted dark:text-muted">
                {cartCount} {cartCount === 1 ? 'item' : 'items'} in your cart
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <KeyBadge>Esc</KeyBadge>
            <button
              type="button"
              onClick={close}
              className="cart-row-control h-9 w-9 rounded-lg border border-border bg-surface-soft/60 text-muted hover:text-main dark:text-main"
              aria-label="Close cart drawer"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Items Area */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-4">
          <CartStatus />
          <MotionList
            items={cart}
            itemKey={cartItemKey}
            entranceId="cart-drawer"
            animateChanges
            className="space-y-3"
            empty={!loading && !error && signedIn && !missing.length ? empty : null}
          >
            {(item) => (
              <CartItemRow
                busy={loading || !!error}
                item={item}
                stock={Math.min(99, item.product.stock)}
                onQuantityChange={updateCartQuantity}
                onRemove={removeFromCart}
                onMoveToWishlist={moveToWishlist}
                onNavigate={close}
              />
            )}
          </MotionList>
        </div>

        {/* Fixed Bottom Summary */}
        {cart.length > 0 && (
          <div className="shrink-0 space-y-3 border-t border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lg dark:border-border dark:bg-surface">
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between gap-2 text-muted dark:text-main">
                <dt>Subtotal</dt>
                <dd className="font-sans text-sm font-bold text-main dark:text-main price">
                  {formatPrice(cartSubtotal)}
                </dd>
              </div>
              {savings > 0 && (
                <div className="flex justify-between gap-2 text-success-ink dark:text-success-ink font-medium">
                  <dt>Total savings</dt>
                  <dd className="font-sans font-semibold price">-{formatPrice(savings)}</dd>
                </div>
              )}
            </dl>

            <div className="grid grid-cols-2 gap-2.5">
              <KeycapButton
                variant="outline"
                className="min-h-11 font-semibold"
                onClick={() => {
                  close();
                  navigate('/cart');
                }}
              >
                View Cart
              </KeycapButton>
              <KeycapButton
                variant="primary"
                className="min-h-11 font-bold"
                onClick={() => {
                  close();
                  navigate('/checkout');
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>Checkout</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </KeycapButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
