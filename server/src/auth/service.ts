import { createHmac, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { MongoServerError } from 'mongodb';
import { User } from '../models/User.js';
import type { z } from 'zod';
import type { registration } from './validation.js';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

type Account = InstanceType<typeof User>;

export function canAccessAdmin(user: Pick<Account, 'role' | 'isActive'> | undefined): boolean {
  return user?.isActive === true && user.role === 'admin';
}

function publicUser(user: Account) {
  return {
    id: user.id as string, name: user.name, email: user.email, role: user.role,
    isActive: user.isActive, emailVerified: user.emailVerified,
    ...(canAccessAdmin(user) ? { capabilities: { adminPanel: true as const } } : {}),
  };
}
export type PublicUser = ReturnType<typeof publicUser>;

let activeHashes = 0;
export async function withHashCapacity<T>(operation: () => Promise<T>): Promise<T> {
  if (activeHashes >= 2) throw new ApiError(503, 'Password service busy');
  activeHashes++;
  try { return await operation(); }
  catch (error) {
    // Argon2 could not get its 64 MiB. Nothing was checked or changed, so ask the person to try again.
    if (!(error instanceof Error && error.message === 'Memory allocation error')) throw error;
    console.error(JSON.stringify({ event: 'password_memory_unavailable', rssMb: Math.round(process.memoryUsage().rss / 1048576) }));
    throw new ApiError(503, 'Password service busy');
  } finally { activeHashes--; }
}

function verifyPassword(hash: string, password: string) {
  return withHashCapacity(() => argon2.verify(hash, password));
}

export function hashPassword(value: string) {
  return withHashCapacity(() => argon2.hash(value, { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 }));
}
const dummyHash = await hashPassword(randomBytes(32).toString('hex'));

export interface Identity { userId: string; credentialTag: string }

// The tag changes atomically with the stored password, including for logins racing a change.
function credentialTag(user: Account, secret: string) {
  if (typeof user.securityVersion !== 'string' || !/^[a-f0-9]{64}$/.test(user.securityVersion)) return null;
  return createHmac('sha256', secret).update('auth-credential\0' + user.id + '\0' + user.passwordHash + '\0' + user.securityVersion).digest('hex');
}

export async function registerCustomer(input: z.infer<typeof registration>) {
  const passwordHash = await hashPassword(input.password);
  try {
    return publicUser(await User.create({ name: input.name, email: input.email, role: 'customer', passwordHash,
      securityVersion: randomBytes(32).toString('hex') }));
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new ApiError(409, 'Unable to register this account');
    }
    throw error;
  }
}

export async function verifyLogin(email: string, password: string, secret: string) {
  let account = await User.findOne({ email }).select('+passwordHash +securityVersion');
  const valid = await verifyPassword(account?.passwordHash ?? dummyHash, password);
  if (!valid || !account?.isActive) throw new ApiError(401, 'Invalid email or password');
  // Older accounts acquire a version only after password verification. The conditional
  // update cannot win against suspension or a password change.
  if (account.securityVersion === undefined) {
    const version = randomBytes(32).toString('hex');
    account = await User.findOneAndUpdate({ _id: account._id, isActive: true, passwordHash: account.passwordHash,
      securityVersion: { $exists: false } }, { $set: { securityVersion: version } }, { returnDocument: 'after' }).select('+passwordHash +securityVersion');
    if (!account) throw new ApiError(401, 'Invalid email or password');
  }
  const tag = credentialTag(account, secret);
  if (!tag) throw new ApiError(401, 'Invalid email or password');
  return { userId: account.id as string, credentialTag: tag };
}

async function currentAccount(identity: Identity, secret: string) {
  const account = await User.findOne({ _id: identity.userId, isActive: true }).select('+passwordHash +securityVersion')
    .readConcern('linearizable').maxTimeMS(5000);
  const tag = account && credentialTag(account, secret);
  if (!account || !tag || typeof identity.credentialTag !== 'string' || tag !== identity.credentialTag) return null;
  return account;
}

export async function authenticatedUser(identity: Identity, secret: string) {
  const account = await currentAccount(identity, secret);
  return account && publicUser(account);
}

export async function updateProfile(identity: Identity, name: string, secret: string) {
  const account = await currentAccount(identity, secret);
  if (!account) throw new ApiError(401, 'Authentication required');
  const updated = await User.findOneAndUpdate({ _id: account._id, isActive: true, passwordHash: account.passwordHash,
    securityVersion: account.securityVersion }, { $set: { name } }, { returnDocument: 'after', runValidators: true });
  if (!updated) throw new ApiError(401, 'Authentication required');
  return publicUser(updated);
}

export async function changePassword(identity: Identity, current: string, next: string, secret: string) {
  const account = await currentAccount(identity, secret);
  if (!account) throw new ApiError(401, 'Authentication required');
  if (!await verifyPassword(account.passwordHash, current)) throw new ApiError(403, 'Current password is incorrect');
  const passwordHash = await hashPassword(next);
  const result = await User.updateOne(
    { _id: account._id, isActive: true, passwordHash: account.passwordHash, securityVersion: account.securityVersion },
    { $set: { passwordHash } },
  );
  if (result.modifiedCount !== 1) throw new ApiError(401, 'Authentication required');
}

export async function confirmEmail(identity: Identity, secret: string) {
  const account = await currentAccount(identity, secret);
  if (!account) throw new ApiError(401, 'Authentication required');
  const updated = await User.findOneAndUpdate({ _id: account._id, email: account.email, isActive: true, securityVersion: account.securityVersion },
    { $set: { emailVerified: true } }, { returnDocument: 'after' });
  if (!updated) throw new ApiError(401, 'Authentication required');
  return publicUser(updated);
}

export async function activeAccount(email: string, role: 'customer' | 'admin') {
  const account = await User.findOne({ email, role, isActive: true });
  return account && { id: account.id as string, name: account.name, email: account.email };
}

/** Call only after the caller has proved control of the address. The new version ends every session. */
export async function replacePassword(userId: string, passwordHash: string) {
  const result = await User.updateOne({ _id: userId, isActive: true },
    { $set: { passwordHash, emailVerified: true, securityVersion: randomBytes(32).toString('hex') } });
  return result.matchedCount === 1;
}
