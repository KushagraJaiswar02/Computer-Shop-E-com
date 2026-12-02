import mongoose from 'mongoose';
import { MongoServerError } from 'mongodb';
import { User, argon2idHash } from '../models/User.js';

export async function connectDatabase(uri: string) {
  mongoose.set('runValidators', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: false, autoCreate: false });
  try {
    const db = mongoose.connection.db!;
    const validator = { $jsonSchema: {
      bsonType: 'object', additionalProperties: false,
      required: ['name', 'email', 'passwordHash', 'role', 'isActive', 'emailVerified', 'createdAt', 'updatedAt'],
      properties: {
        _id: { bsonType: 'objectId' },
        name: { bsonType: 'string', minLength: 2, maxLength: 80 },
        email: { bsonType: 'string', maxLength: 254, pattern: /^[^A-Z\s@]+@[^A-Z\s@]+\.[^A-Z\s@]+$/.source },
        passwordHash: { bsonType: 'string', pattern: argon2idHash.source },
        role: { enum: ['customer', 'admin'] }, isActive: { bsonType: 'bool' }, emailVerified: { bsonType: 'bool' },
        createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' },
      },
    } };
    const collection = User.collection.name;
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
