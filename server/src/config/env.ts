import { MongoClient } from 'mongodb';
import { z } from 'zod';

const blockedProductionDatabases = new Set(['compshop_dev', 'compshop_test', 'test', 'admin', 'local', 'config']);

function isDisallowedProductionDbName(dbName: string | undefined): boolean {
  const normalized = dbName?.trim().toLowerCase();
  if (!normalized) return true;
  if (blockedProductionDatabases.has(normalized)) return true;
  return /(?:^|[-_])(?:dev|test)$|^(?:dev|test)[-_]/.test(normalized);
}

function validMongoTransport(value: string, production: boolean): boolean {
  try {
    // Constructing the client validates driver syntax and options without opening a connection.
    const { options } = new MongoClient(value);
    if (options.tlsInsecure || options.tlsAllowInvalidCertificates || options.tlsAllowInvalidHostnames ||
        options.rejectUnauthorized === false || options.checkServerIdentity) return false;
    if (production && (!/^mongodb(?:\+srv)?:\/\/[^/?]+\/[^/?]+(?:\?|$)/i.test(value) || isDisallowedProductionDbName(options.dbName))) return false;
    if (options.readPreference.mode !== 'primary' || (options.writeConcern?.w !== undefined && options.writeConcern.w !== 'majority') ||
        options.writeConcern?.journal === false || (options.readConcern && options.readConcern.level !== 'majority')) return false;
    if (!production || options.tls) return true;
    return options.directConnection === true && options.hosts.length === 1 &&
      ['127.0.0.1', '::1'].includes(options.hosts[0].host ?? '');
  } catch {
    return false;
  }
}

const origin = z.string().transform((value, ctx) => {
  const url = URL.parse(value.trim());
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.hostname.includes('*') ||
      url.username || url.password || url.href !== url.origin + '/') {
    ctx.addIssue({ code: 'custom', message: 'Expected an exact HTTP(S) origin' });
    return z.NEVER;
  }
  return url.origin;
});

const schema = z.object({
  RAZORPAY_MODE: z.literal('test').optional(),
  RAZORPAY_KEY_ID: z.string().regex(/^rzp_test_[A-Za-z0-9]+$/).optional(),
  RAZORPAY_KEY_SECRET: z.string().regex(/^\S+$/).optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(1).refine(value => value.trim() === value).optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']),
  RENDER: z.literal('true').optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  MONGODB_URI: z.string().min(1),
  SESSION_SECRET: z.string().regex(/^[0-9a-f]{64}$/i),
  FRONTEND_ORIGINS: z.string().transform(value => value.split(',')).pipe(z.array(origin).min(1)),
  SESSION_MAX_AGE_SECONDS: z.coerce.number().int().min(1).max(60 * 60 * 24 * 30).default(28800),
  SESSION_SAME_SITE: z.literal('lax').default('lax'),
  TRUST_PROXY: z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]).refine(value => !value.endsWith('/0')).optional(),
}).superRefine((env, ctx) => {
  const keys = ['RAZORPAY_MODE', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'] as const;
  if (keys.some(key => env[key] !== undefined)) {
    for (const key of keys) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required for Razorpay Test Mode' });
    }
    if (env.RAZORPAY_KEY_SECRET && env.RAZORPAY_KEY_SECRET === env.RAZORPAY_WEBHOOK_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['RAZORPAY_WEBHOOK_SECRET'], message: 'Use an independent webhook secret' });
    }
  }
  if (!validMongoTransport(env.MONGODB_URI, env.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['MONGODB_URI'], message: 'Invalid database connection or TLS settings' });
  }
  if (env.NODE_ENV === 'production' && (env.FRONTEND_ORIGINS.length !== 1 || !env.FRONTEND_ORIGINS[0].startsWith('https://'))) {
    ctx.addIssue({ code: 'custom', path: ['FRONTEND_ORIGINS'], message: 'Production requires HTTPS origins' });
  }
});

export type Environment = z.infer<typeof schema>;

export function readEnvironment(source: NodeJS.ProcessEnv = process.env): Environment {
  for (const key of ['DEBUG', 'NODE_DEBUG', 'MONGODB_LOG_COMMAND', 'MONGODB_LOG_ALL']) {
    if (source[key]?.trim()) throw new Error('Invalid server environment: ' + key);
  }
  if (source.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('Invalid server environment: NODE_TLS_REJECT_UNAUTHORIZED');
  const result = schema.safeParse({
    ...source,
    FRONTEND_ORIGINS: source.FRONTEND_ORIGINS ?? (source.RENDER === 'true' ? source.RENDER_EXTERNAL_URL : undefined),
  });
  if (!result.success) {
    const keys = new Set(result.error.issues.map(issue => issue.path[0]));
    throw new Error(`Invalid server environment: ${[...keys].join(', ')}`);
  }
  return result.data;
}
