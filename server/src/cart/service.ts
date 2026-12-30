import { MongoServerError, type Db } from 'mongodb';
import { ApiError } from '../auth/service.js';
import { isPayable } from '../catalog/validation.js';
import { publicProduct, type ProductRow } from '../catalog/models.js';
import { maxLines, maxQuantity } from './validation.js';

type Line = { productId: string; quantity: number; observedPriceMinor: number };
type Cart = { _id: string; lines: Line[]; revision: number; createdAt: Date; updatedAt: Date };

export async function prepareCarts(db: Db) {
  const integer = { bsonType: 'number', multipleOf: 1 };
  const validator = { $and: [
    { $jsonSchema: { bsonType: 'object', additionalProperties: false,
      required: ['_id','lines','revision','createdAt','updatedAt'], properties: {
        _id: { bsonType: 'string', pattern: '^[a-f0-9]{24}$' }, revision: { ...integer, minimum: 1 },
        createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' },
        lines: { bsonType: 'array', maxItems: maxLines, items: { bsonType: 'object', additionalProperties: false,
          required: ['productId','quantity','observedPriceMinor'], properties: {
            productId: { bsonType: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 96 },
            quantity: { ...integer, minimum: 1, maximum: maxQuantity },
            observedPriceMinor: { ...integer, minimum: 0, maximum: 10000000000 },
          } } },
      } } },
    { $expr: { $eq: [{ $size: '$lines' }, { $size: { $setUnion: ['$lines.productId', []] } }] } },
  ] };
  try { await db.createCollection('carts', { validator }); }
  catch (error) {
    if (!(error instanceof MongoServerError && error.code === 48)) throw error;
    await db.command({ collMod: 'carts', validator });
  }
}

export class Carts {
  constructor(private db: Db) {}
  private get carts() { return this.db.collection<Cart>('carts'); }
  private get products() { return this.db.collection<ProductRow>('products'); }

  async read(owner: string) {
    const cart = await this.carts.findOne({ _id: owner });
    const lines = cart?.lines ?? [];
    const rows = await this.products.find({ _id: { $in: lines.map(l => l.productId) }, published: true, archived: false }).toArray();
    const products = new Map(rows.map(p => [p._id, p]));
    let subtotalMinor = 0, savingsMinor = 0;
    const items = lines.map(({ productId, quantity, observedPriceMinor }) => {
      const p = products.get(productId);
      const issue = !p || !isPayable(p.priceMinor) ? 'unavailable' : p.stock < quantity ? 'insufficient_stock' : null;
      const lineTotalMinor = p && !issue ? p.priceMinor * quantity : 0;
      subtotalMinor += lineTotalMinor;
      if (p && !issue) savingsMinor += Math.max(0, (p.originalPriceMinor ?? p.priceMinor) - p.priceMinor) * quantity;
      return { productId, quantity, product: p ? publicProduct(p, new Map()) : null, issue, lineTotalMinor,
        priceChanged: !!p && p.priceMinor !== observedPriceMinor, observedPriceMinor };
    });
    return { revision:cart?.revision ?? 0, currency: 'INR', items, subtotalMinor, savingsMinor };
  }

  async set(owner: string, productId: string, quantity: number, increment: boolean, expectedRevision?:number) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const [cart, p] = await Promise.all([this.carts.findOne({ _id: owner }),
        this.products.findOne({ _id: productId, published: true, archived: false }, { projection: { stock: 1, priceMinor: 1 } })]);
      if(expectedRevision!==undefined && (cart?.revision ?? 0)!==expectedRevision) throw new ApiError(409,'Cart changed. Refresh your cart before trying again.');
      if (!p || !isPayable(p.priceMinor)) throw new ApiError(409, 'This product is unavailable.');
      const lines = cart?.lines ?? [];
      const index = lines.findIndex(line => line.productId === productId);
      if (!increment && index < 0) throw new ApiError(404, 'Item is no longer in the cart.');
      if (index < 0 && lines.length >= maxLines) throw new ApiError(409, 'Cart item limit reached.');
      const count = quantity + (increment && index >= 0 ? lines[index].quantity : 0);
      if (count > maxQuantity || count > p.stock) throw new ApiError(409, 'Requested quantity exceeds available stock or the item limit.');
      const line = { productId, quantity: count, observedPriceMinor: p.priceMinor };
      if (index >= 0) lines[index] = line; else lines.push(line);
      const updatedAt = new Date();
      if (cart) {
        const result = await this.carts.updateOne({ _id: owner, revision: cart.revision },
          { $set: { lines, updatedAt }, $inc: { revision: 1 } });
        if (result.matchedCount) return;
      } else {
        try { await this.carts.insertOne({ _id: owner, revision: 1, lines, createdAt: updatedAt, updatedAt }); return; }
        catch (error) { if (!(error instanceof MongoServerError && error.code === 11000)) throw error; }
      }
      if(expectedRevision!==undefined) throw new ApiError(409,'Cart changed. Refresh your cart before trying again.');
    }
    throw new ApiError(409, 'Cart changed concurrently. Refresh and try again.');
  }

  async remove(owner: string, productId?: string, expectedRevision?:number) {
    const update = productId ? { $pull: { lines: { productId } } } : { $set: { lines: [] } };
    if(expectedRevision===0 && !await this.carts.findOne({_id:owner},{projection:{_id:1}})) return;
    const result=await this.carts.updateOne({ _id: owner, ...(expectedRevision===undefined ? {} : {revision:expectedRevision}) }, { ...update, $currentDate: { updatedAt: true }, $inc: { revision: 1 } });
    if(expectedRevision!==undefined && !result.matchedCount) throw new ApiError(409,'Cart changed. Refresh your cart before trying again.');
  }
}
