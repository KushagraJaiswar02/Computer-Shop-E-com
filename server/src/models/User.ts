import { Schema, model } from 'mongoose';
import { accountEmail } from '../auth/validation.js';

export const argon2idHash = /^\$argon2id\$v=19\$m=65536,t=3,p=(?:1|4)\$[A-Za-z0-9+/]{21}[AQgw]\$[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]$/;

const publicProjection = {
  transform: (_document: unknown, result: Record<string, unknown>) => {
    delete result.passwordHash;
    delete result.securityVersion;
  },
};

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  email: {
    type: String, required: true, trim: true, lowercase: true, unique: true,
    validate: (value: string) => accountEmail.safeParse(value).success,
  },
  passwordHash: { type: String, required: true, select: false, match: argon2idHash },
  securityVersion: { type: String, select: false, match: /^[a-f0-9]{64}$/ },
  role: { type: String, enum: ['customer', 'admin'], required: true, default: 'customer' },
  isActive: { type: Boolean, required: true, default: true },
  emailVerified: { type: Boolean, required: true, default: false },
}, {
  timestamps: true,
  strict: 'throw',
  versionKey: false,
  toJSON: publicProjection,
  toObject: publicProjection,
});

export const User = model('User', userSchema);
