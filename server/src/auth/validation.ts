import { z } from 'zod';

export const normalizedEmailPattern = new RegExp(z.regexes.email.source.replaceAll('A-Za-z', 'a-z'));
export const accountEmail = z.string().trim().toLowerCase().pipe(z.string().max(254).regex(normalizedEmailPattern));
const password = z.string().min(15).max(128).refine(value => value.trim().length > 0);
const currentPassword = z.string().min(1).max(128);

export const registration = z.strictObject({ name: z.string().trim().min(2).max(80), email: accountEmail, password });
export const profileUpdate = z.strictObject({ name: z.string().trim().min(2).max(80) });
export const login = z.strictObject({ email: accountEmail, password: currentPassword });
export const passwordChange = z.strictObject({ currentPassword, newPassword: password })
  .refine(input => input.currentPassword !== input.newPassword);
export const emptyBody = z.strictObject({}).default({});
