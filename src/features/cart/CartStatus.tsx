import { Link } from 'react-router-dom';
import { formatPrice } from '../../lib/utils';
import { useCart } from './useCart';

export function CartStatus() {
  const cart = useCart();
  return <div aria-live="polite" className="space-y-2 text-sm">
    {cart.loading && <p role="status">Updating cart…</p>}
    {cart.error && <p role="alert">{cart.error} <button onClick={cart.refresh} className="underline">Refresh cart</button></p>}
    {!cart.signedIn && !cart.loading && <Link to="/login?returnTo=%2Fcart" className="underline">Sign in to use your cart</Link>}
    {cart.missing.map(id => <p key={id}>{id} is unavailable. <button className="underline" onClick={() => cart.removeFromCart(id)}>Remove {id}</button></p>)}
    {cart.changes.map(line => <p key={line.id}>Price changed for {line.id}. Previously {formatPrice(line.previous)}.</p>)}
    {cart.shortages.map(id => <p key={id}>{id} has insufficient stock. Its line is excluded from the subtotal.</p>)}
  </div>;
}
