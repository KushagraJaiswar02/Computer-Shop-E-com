import { z } from 'zod';
import { slug } from '../catalog/validation.js';

export const maxQuantity = 99;
export const maxLines = 100;
export const revision = z.int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const quantityBody = z.strictObject({ quantity: z.int().min(1).max(maxQuantity), expectedRevision:revision });
export const addBody = quantityBody.extend({ productId: slug });
export const removeBody = z.strictObject({expectedRevision:revision});
