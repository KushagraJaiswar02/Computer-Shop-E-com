import { AccountBasket, BasketService } from './contracts';
import { clone, delay, readDatabase, requireUser, withUser, writeDatabase } from './mockStorage';

export const mockBasketService: BasketService = {
  get: () => withUser((db, user) => ({ wishlist: db.baskets[user.id]?.wishlist ?? [] })),
  mergeGuestIntoAccount: (guest, token) => withUser((db, user) => {
    const account = { wishlist: db.baskets[user.id]?.wishlist ?? [] };
    const imported = db.guestMerges[user.id] || [];
    if (imported.includes(token)) return account;
    const merged = { wishlist: [...new Set([...account.wishlist, ...guest.wishlist])] };
    db.baskets[user.id] = merged; db.guestMerges[user.id] = [...imported, token];
    return merged;
  }, true),
  async save(userId, basket) {
    const db = readDatabase(); requireUser(userId);
    db.baskets[userId] = clone(basket); writeDatabase(db);
    await delay();
  },
};
