import { z } from 'zod';
import { slug } from '../catalog/validation.js';

export const maxQuantity = 99;
export const maxLines = 100;
export const quantityBody = z.strictObject({ quantity: z.int().min(1).max(maxQuantity) });
export const addBody = quantityBody.extend({ productId: slug });
