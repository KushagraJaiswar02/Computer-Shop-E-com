import type { Connection } from 'mongoose';
import { User } from '../models/User.js';
import { registration } from './validation.js';
import { hashPassword } from './service.js';

/** Called only by a trusted operator process, never from an HTTP route. */
export async function provisionFirstAdmin(connection: Connection, credentials: unknown) {
  const input = registration.parse(credentials);
  const passwordHash = await hashPassword(input.password);
  return connection.getClient().withSession(session => session.withTransaction(async () => {
    const guards = connection.db!.collection<{ _id: string; createdAt: Date }>('adminProvisioning');
    await guards.insertOne({ _id: 'first-admin', createdAt: new Date() }, { session });
    if (await User.exists({ role: 'admin' }).session(session)) {
      throw new Error('An administrator already exists. No account was changed.');
    }
    if (await User.exists({ email: input.email }).session(session)) {
      throw new Error('The email already belongs to an account. No account was changed.');
    }
    const [admin] = await User.create([{ name: input.name, email: input.email, passwordHash, role: 'admin', emailVerified: true }], { session });
    return { id: admin.id as string, email: admin.email };
  }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority', journal: true } }));
}
