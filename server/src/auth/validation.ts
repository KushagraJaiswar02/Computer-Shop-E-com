import { z } from 'zod';

export const normalizedEmailPattern = new RegExp(z.regexes.email.source.replaceAll('A-Za-z', 'a-z'));
export const accountEmail = z.string().trim().toLowerCase().pipe(z.string().max(254).regex(normalizedEmailPattern));
const password = z.string().min(8).max(128).refine(value => value.trim().length > 0);
const currentPassword = z.string().min(1).max(128);

export const registration = z.strictObject({ name: z.string().trim().min(2).max(80), email: accountEmail, password });
export const profileUpdate = z.strictObject({ name: z.string().trim().min(2).max(80) });
const challenge = z.strictObject({ token: z.string().max(300), solution: z.string().regex(/^\d{1,12}$/) });
export const login = z.strictObject({ email: accountEmail, password: currentPassword, challenge: challenge.optional(),
  // Administrator one-time code, or a recovery code.
  code: z.string().regex(/^(\d{6}|[0-9a-f]{10})$/).optional() });
export const passwordChange = z.strictObject({ currentPassword, newPassword: password })
  .refine(input => input.currentPassword !== input.newPassword);
export const emptyBody = z.strictObject({}).default({});
export const mfaSetup = z.strictObject({ password: z.string().min(1).max(128) });
export const mfaEnable = z.strictObject({ code: z.string().regex(/^\d{6}$/) });
const emailCode = z.string().trim().regex(/^\d{6}$/);
export const verifyEmail = z.strictObject({ code: emailCode });
export const forgotPassword = z.strictObject({ email: accountEmail });
export const resetPassword = z.strictObject({ email: accountEmail, code: emailCode, newPassword: password });
// Administrator accounts control the whole shop, so a recovered one needs a longer password.
export const adminPassword = password.min(12);
export const adminRecovery = z.strictObject({ email: accountEmail, code: z.string().trim().max(20).regex(/^[A-Za-z0-9 -]+$/),
  secondFactor: z.string().trim().toLowerCase().regex(/^(\d{6}|[0-9a-f]{10})$/), newPassword: adminPassword });
