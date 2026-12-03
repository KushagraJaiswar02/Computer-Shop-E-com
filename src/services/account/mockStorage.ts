import { accountConfig } from '../../config/account';
import { CustomerAddress } from '../../types';
import { AccountBasket, AccountOrder, AccountUser, CardDetails, ProductRequest } from './contracts';
import { createDemoRecords } from './demoSeed';

export interface MockDatabase {
  version: 2;
  orders: AccountOrder[];
  requests: ProductRequest[];
  addresses: (CustomerAddress & { userId: string })[];
  cards: (CardDetails & { userId: string })[];
  baskets: Record<string, AccountBasket>;
  guestMerges: Record<string, string[]>;
}
export const delay = () => new Promise<void>(resolve => setTimeout(resolve, accountConfig.MOCK_LATENCY_MS));
export const clone = <T,>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));
export const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
let recordOwner: AccountUser | null = null;
export const currentRecordOwner = () => recordOwner;
export function setRecordOwner(user: AccountUser | null) { recordOwner = user; }
export function writeDatabase(db: MockDatabase) {
  try {
    const serialized = JSON.stringify(db);
    // Avoid redundant storage events and refresh loops between open tabs.
    if (localStorage.getItem(accountConfig.STORAGE_KEY) !== serialized) localStorage.setItem(accountConfig.STORAGE_KEY, serialized);
  }
  catch { throw new Error('Account data could not be saved in this browser. Check browser storage settings and try again.'); }
}
export function readDatabase(): MockDatabase {
  let saved: string | null;
  try { saved = localStorage.getItem(accountConfig.STORAGE_KEY); }
  catch { throw new Error('Browser storage is unavailable. Enable local storage to use saved shop records.'); }
  if (saved) {
    try {
      const data = JSON.parse(saved);
      const { orders, requests, addresses, cards = [], baskets, guestMerges } = data;
      if (![1, 2].includes(data.version) || ![orders, requests, addresses, cards].every(Array.isArray) || !baskets || !guestMerges) throw new Error();
      const db: MockDatabase = { version: 2, orders, requests, addresses, cards, baskets, guestMerges };
      if (data.version === 1 || 'users' in data || 'sessionId' in data) writeDatabase(db);
      return db;
    }
    catch { throw new Error('Saved mock account data could not be read. Reset the mock account storage or try another browser profile.'); }
  }
  const fixtures = accountConfig.ENABLE_DEMO_SEED ? createDemoRecords() : { orders: [], requests: [] };
  const db: MockDatabase = { version: 2, ...fixtures, addresses: [], cards: [], baskets: {}, guestMerges: {} };
  writeDatabase(db); return db;
}
export function requireUser(expectedId?: string | null): AccountUser {
  if (!recordOwner || (expectedId !== undefined && recordOwner.id !== expectedId)) throw new Error('Your session has ended. Please sign in again.');
  return recordOwner;
}
export async function withUser<T>(action: (db: MockDatabase, user: AccountUser) => T, save = false): Promise<T> {
  const expected = requireUser().id;
  await delay();
  const user = requireUser(expected), db = readDatabase();
  const result = action(db, user);
  if (save) writeDatabase(db);
  return clone(result);
}

export function removeDemoSeed() {
  const db = readDatabase(), id = 'mock-demo-customer';
  db.orders = db.orders.filter(order => order.userId !== id);
  db.requests = db.requests.filter(request => request.userId !== id);
  db.addresses = db.addresses.filter(address => address.userId !== id);
  db.cards = db.cards.filter(card => card.userId !== id);
  delete db.baskets[id];
  delete db.guestMerges[id];
  writeDatabase(db);
}
