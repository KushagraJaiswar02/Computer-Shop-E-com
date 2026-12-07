import { api } from './api';
import { product, rupees } from './catalog';

interface CartResponse {
  revision:number; currency: string; subtotalMinor: number; savingsMinor: number;
  items: { productId: string; product: unknown; quantity: number; issue: string | null;
    lineTotalMinor: number; priceChanged: boolean; observedPriceMinor: number }[];
}
export async function requestCart(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', id?: string, quantity?: number, expectedRevision?:number) {
  const path = method === 'POST' ? '/api/cart/items' : id ? `/api/cart/items/${encodeURIComponent(id)}` as const : '/api/cart';
  const body = method === 'POST' ? { productId: id, quantity,expectedRevision } : method === 'PATCH' ? { quantity,expectedRevision } : method==='DELETE' ? {expectedRevision} : undefined;
  const result = await api<CartResponse>(path, method, body);
  if (result.currency !== 'INR' || !Number.isSafeInteger(result.revision) || result.revision<0 || !Array.isArray(result.items)) throw new Error('Invalid cart response.');
  const cart = result.items.flatMap(line => {
    if (!line.product) return [];
    const item = product(line.product);
    return [{ product: item, quantity: line.quantity, unitPrice: item.price, lineTotal: rupees(line.lineTotalMinor) }];
  });
  return { revision:result.revision, cart, missing: result.items.filter(line => !line.product).map(line => line.productId),
    changes: result.items.filter(line => line.priceChanged).map(line => ({ id: line.productId, previous: rupees(line.observedPriceMinor) })),
    shortages: result.items.filter(line => line.issue === 'insufficient_stock').map(line => line.productId),
    cartCount: result.items.reduce((sum, line) => sum + line.quantity, 0),
    cartSubtotal: rupees(result.subtotalMinor), savings: rupees(result.savingsMinor) };
}
