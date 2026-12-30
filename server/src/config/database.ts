import mongoose from 'mongoose';
import { MongoServerError } from 'mongodb';
import { User, argon2idHash } from '../models/User.js';
import { normalizedEmailPattern } from '../auth/validation.js';

export async function connectDatabase(uri: string) {
  mongoose.set('runValidators', true);
  await mongoose.connect(uri, { readPreference: 'primary', readConcern: { level: 'majority' },
    writeConcern: { w: 'majority', journal: true, wtimeoutMS: 5000 }, serverSelectionTimeoutMS: 5000, maxPoolSize: 20, connectTimeoutMS: 10000,
    // A hung connection must not hold a visitor's request open for minutes.
    socketTimeoutMS: 45000, autoIndex: false, autoCreate: false });
  try {
    const db = mongoose.connection.db!;
    const validator = { $jsonSchema: {
      bsonType: 'object', additionalProperties: false,
      required: ['name', 'email', 'passwordHash', 'role', 'isActive', 'emailVerified', 'createdAt', 'updatedAt'],
      properties: {
        _id: { bsonType: 'objectId' },
        name: { bsonType: 'string', minLength: 2, maxLength: 80, pattern: /^\S[\s\S]*\S$/.source },
        email: { bsonType: 'string', maxLength: 254, pattern: normalizedEmailPattern.source },
        passwordHash: { bsonType: 'string', pattern: argon2idHash.source },
        securityVersion: { bsonType: 'string', pattern: '^[a-f0-9]{64}$' },
        role: { enum: ['customer', 'admin'] }, isActive: { bsonType: 'bool' }, emailVerified: { bsonType: 'bool' },
        createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' },
      },
    } };
    const collection = User.collection.name;
    const invalid = await db.collection(collection).findOne({ $nor: [validator] }, { projection: { _id: 1 } });
    if (invalid) throw new Error('Existing users require migration before startup');
    try {
      await db.createCollection(collection, { validator });
    } catch (error) {
      if (!(error instanceof MongoServerError) || error.code !== 48) throw error;
      await db.command({ collMod: collection, validator, validationLevel: 'strict', validationAction: 'error' });
    }
    await User.createIndexes();
    return mongoose.connection;
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
}
