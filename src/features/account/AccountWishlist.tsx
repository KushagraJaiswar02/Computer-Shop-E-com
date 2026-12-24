import React, { useMemo, useRef, useState } from 'react';
import { Heart, ShoppingBag } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../../components/product/ProductCard';
import { MotionList, productKey } from '../../components/motion/MotionList';
import { buttonClass, EmptyAccountState, panelClass } from './AccountUi';

export const AccountWishlist: React.FC = () => {
  const { wishlist, products, addToCart, removeFromWishlist, setIsCartOpen, loading } = useStore();
  const batchLock = useRef(false);
  const [moving, setMoving] = useState(false);
  const [moveMessage, setMoveMessage] = useState('');

  const savedProducts = useMemo(
    () => products.filter((p) => wishlist.includes(p.id)),
    [products, wishlist]
  );
  const inStock = savedProducts.filter(
    (product) => product.stockStatus !== 'out_of_stock' && product.stock > 0
  );

  const moveToCart = async (product: typeof products[number]) => {
    if (batchLock.current || !(await addToCart(product, 1))) return false;
    removeFromWishlist(product.id);
    return true;
  };

  const moveAllToCart = async () => {
    if (batchLock.current) return;
    batchLock.current = true;
    setMoving(true);
    setMoveMessage('');
    let moved = 0;
    try {
      for (const product of inStock) {
        if (!(await addToCart(product, 1, { openCart: false }))) break;
        removeFromWishlist(product.id);
        moved++;
      }
      if (moved === inStock.length) setIsCartOpen(true);
      else
        setMoveMessage(
          `${moved} of ${inStock.length} items moved. The remaining items are still saved. Check your cart before trying again.`
        );
    } finally {
      batchLock.current = false;
      setMoving(false);
    }
  };

  return (
    <div className="wishlist-page space-y-5">
      <div className={`${panelClass} flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
        <div>
          <h1 className="text-2xl font-bold text-main dark:text-main">
            Wishlist ({savedProducts.length})
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Saved only in this browser. Your wishlist does not sync between devices.
          </p>
        </div>

        {savedProducts.length > 0 && (
          <button
            type="button"
            onClick={() => void moveAllToCart()}
            disabled={moving || loading || inStock.length === 0}
            className={buttonClass}
          >
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            <span>{moving ? 'Moving saved items…' : 'Move All In-Stock to Cart'}</span>
          </button>
        )}
      </div>

      {moveMessage && (
        <p className="text-sm text-main dark:text-main font-medium" role="status">
          {moveMessage}
        </p>
      )}

      <MotionList
        items={savedProducts}
        itemKey={productKey}
        entranceId="account-wishlist"
        animateChanges
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4"
        empty={
          <EmptyAccountState
            icon={<Heart className="w-6 h-6 text-danger-ink" />}
            title="Your wishlist is empty"
            description="Save laptops, graphics cards, and components while browsing to compare or move them to your cart later."
            to="/shop"
            action="Browse Products"
          />
        }
      >
        {(product) => (
          <ProductCard
            product={product}
            onAddToCart={moveToCart}
            cartActionLabel="Move to cart"
            muteUnavailable
          />
        )}
      </MotionList>
    </div>
  );
};
