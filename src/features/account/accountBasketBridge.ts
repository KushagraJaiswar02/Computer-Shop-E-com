import { useBaseStore } from '../../context/StoreContext';
import { AccountBasket } from '../../services/account/contracts';

type StoreBridge = Pick<ReturnType<typeof useBaseStore>, 'wishlist' | 'toggleWishlist' | 'setIsCartOpen'>;

export function applyAccountBasket(store: StoreBridge, basket: AccountBasket) {
  const current = new Set(store.wishlist), target = new Set(basket.wishlist);
  current.forEach(id => { if (!target.has(id)) store.toggleWishlist(id); });
  target.forEach(id => { if (!current.has(id)) store.toggleWishlist(id); });
  store.setIsCartOpen(false);
}
