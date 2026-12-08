import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../account/useAuth';
import { useBaseStore } from '../../context/StoreContext';
import { requestCart } from '../../services/cart';
import { ApiError, NetworkError } from '../../services/api';
import type { Product } from '../../types';

const empty = { cart: [], missing: [], changes: [], shortages: [], cartCount: 0, cartSubtotal: 0, savings: 0 };
type Snapshot = Awaited<ReturnType<typeof requestCart>>;

function useServerCart() {
  const auth = useAuth();
  const { isCartOpen, setIsCartOpen } = useBaseStore();
  const navigate = useNavigate(), location = useLocation();
  const owner = auth.user?.id;
  const scope = useMemo(() => ({ owner, queue: Promise.resolve(), active: true, writing: false, needsRefresh: false, revision:undefined as number|undefined }), [owner]);
  const channel = useRef<BroadcastChannel | null>(null);
  const [state, setState] = useState<{ scope: typeof scope; data?: Snapshot; error?: string; loading?: boolean }>();
  const current = state?.scope === scope ? state : undefined;

  function run(method: Parameters<typeof requestCart>[0], id?: string, quantity?: number) {
    if (!owner || auth.initializing) {
      if (!auth.initializing && method !== 'GET') navigate('/login?returnTo=' + encodeURIComponent(location.pathname + location.search));
      return Promise.resolve(false);
    }
    if (method !== 'GET' && (scope.writing || scope.needsRefresh || scope.revision===undefined)) return Promise.resolve(false);
    const expectedRevision=scope.revision;
    if (method !== 'GET') scope.writing = true;
    const execute = async () => {
      if (!scope.active) return false;
      setState(prev => ({ scope, data: prev?.scope === scope ? prev.data : undefined, loading: true }));
      try {
        const data = await requestCart(method, id, quantity,expectedRevision);
        if (!scope.active) return false;
        scope.revision=data.revision;
        if (method === 'GET') scope.needsRefresh = false;
        setState({ scope, data });
        if (method !== 'GET') channel.current?.postMessage('changed');
        return true;
      } catch (failure) {
        if (method !== 'GET' && (failure instanceof NetworkError || failure instanceof ApiError && [404,409].includes(failure.status))) scope.needsRefresh = true;
        if (scope.active) setState(prev => ({ scope, data: prev?.scope === scope ? prev.data : undefined,
          error: failure instanceof NetworkError && method !== 'GET' ? 'The cart update may have completed. Refresh your cart before trying again.' :
            failure instanceof ApiError && [404,409].includes(failure.status) ? `${failure.message} Refresh your cart before trying again.` :
            failure instanceof Error ? failure.message : 'Could not load the cart.' }));
        return false;
      }
    };
    const result = scope.queue.then(execute);
    scope.queue = result.then(() => {});
    return result.finally(() => { if (method !== 'GET') scope.writing = false; });
  }
  const refresh = () => { void run('GET'); };
  useEffect(() => {
    scope.active = true;
    return () => { scope.active = false; };
  }, [scope]);
  const viewingCart = location.pathname === '/cart' || isCartOpen;
  useEffect(() => {
    if (!owner || auth.initializing) return;
    refresh();
    const updates = typeof BroadcastChannel === 'function' ? new BroadcastChannel('compshop-cart') : null;
    channel.current = updates;
    if (updates) updates.onmessage = refresh;
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { updates?.close(); channel.current = null; document.removeEventListener('visibilitychange', visible); };
  }, [scope, auth.initializing, viewingCart]);
  return { ...(current?.data ?? empty), loading: auth.initializing || !!owner && (!current || !!current.loading),
    error: current?.error, refresh, signedIn: !!owner,
    addToCart: async (p: Product, quantity = 1, { openCart = true } = {}) => {
      const ok = await run('POST', p.id, quantity);
      if (ok && openCart) {
        if (window.matchMedia('(max-width: 767px)').matches) navigate('/cart');
        else setIsCartOpen(true);
      }
      return ok;
    },
    updateCartQuantity: (id: string, n: number) => n <= 0 ? run('DELETE', id) : run('PATCH', id, n),
    removeFromCart: (id: string) => run('DELETE', id), clearCart: () => run('DELETE'),
  };
}
const CartContext = createContext<ReturnType<typeof useServerCart> | null>(null);
export function CartProvider({ children }: { children: ReactNode }) {
  const cart = useServerCart();
  const { pathname } = useLocation();
  const { isCartOpen } = useBaseStore();
  return <CartContext.Provider value={cart}>
    {cart.error && pathname !== '/cart' && !isCartOpen && <div role="alert" className="p-3 bg-surface text-main">{cart.error} <button onClick={cart.refresh}>Refresh cart</button></div>}
    {children}</CartContext.Provider>;
}
export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error('CartProvider required');
  return value;
}
