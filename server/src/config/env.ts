import { MongoClient } from 'mongodb';
import { z } from 'zod';
import { parseTrustedProxies } from './proxy.js';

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

const mailbox = z.email().max(254);
const schema = z.object({
  RAZORPAY_MODE: z.enum(['test', 'live']).optional(),
  RAZORPAY_KEY_ID: z.string().regex(/^rzp_(?:test|live)_[A-Za-z0-9]+$/).optional(),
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
  TRUST_PROXY: z.string().transform((value, ctx) => {
    const proxies = parseTrustedProxies(value);
    if (proxies) return proxies;
    ctx.addIssue({ code: 'custom', message: 'Expected IP addresses, CIDR ranges, private or cloudflare' });
    return z.NEVER;
  }).optional(),
  MAIL_PROVIDER: z.enum(['smtp', 'resend', 'log']).optional(),
  MAIL_FROM: z.string().trim().max(200).refine(value => mailbox.safeParse(/^[^<>\r\n"]*<([^<>]+)>$/.exec(value)?.[1] ?? value).success).optional(),
  MAIL_REPLY_TO: mailbox.optional(),
  SMTP_HOST: z.string().regex(/^[A-Za-z0-9.-]+$/).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().regex(/^\S+$/).optional(),
  ADMIN_NOTIFICATION_EMAILS: z.string().transform(value => [...new Set(value.split(',').map(part => part.trim().toLowerCase()).filter(Boolean))])
    .pipe(z.array(mailbox).max(10)).default([]),
}).superRefine((env, ctx) => {
  const keys = ['RAZORPAY_MODE', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'] as const;
  if (keys.some(key => env[key] !== undefined)) {
    for (const key of keys) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required when Razorpay is enabled' });
    }
    if (env.RAZORPAY_MODE && env.RAZORPAY_KEY_ID && !env.RAZORPAY_KEY_ID.startsWith('rzp_' + env.RAZORPAY_MODE + '_'))
      ctx.addIssue({ code: 'custom', path: ['RAZORPAY_KEY_ID'], message: 'The key does not belong to RAZORPAY_MODE' });
    if (env.RAZORPAY_MODE === 'live' && env.NODE_ENV !== 'production')
      ctx.addIssue({ code: 'custom', path: ['RAZORPAY_MODE'], message: 'Live payments require NODE_ENV=production' });
    if (env.RAZORPAY_KEY_SECRET && env.RAZORPAY_KEY_SECRET === env.RAZORPAY_WEBHOOK_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['RAZORPAY_WEBHOOK_SECRET'], message: 'Use an independent webhook secret' });
    }
  }
  const needed = { smtp: ['MAIL_FROM', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'], resend: ['MAIL_FROM', 'RESEND_API_KEY'], log: [] } as const;
  for (const key of env.MAIL_PROVIDER ? needed[env.MAIL_PROVIDER] : [])
    if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required by MAIL_PROVIDER' });
  if (env.MAIL_PROVIDER === 'log' && env.NODE_ENV === 'production')
    ctx.addIssue({ code: 'custom', path: ['MAIL_PROVIDER'], message: 'log prints one-time codes and is for development only' });
  if (!validMongoTransport(env.MONGODB_URI, env.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['MONGODB_URI'], message: 'Invalid database connection or TLS settings' });
  }
  if (env.NODE_ENV === 'production' && (env.FRONTEND_ORIGINS.length !== 1 || !env.FRONTEND_ORIGINS[0].startsWith('https://'))) {
    ctx.addIssue({ code: 'custom', path: ['FRONTEND_ORIGINS'], message: 'Production requires HTTPS origins' });
  }
});

/** A setting only the operator can correct. Its message is safe to print. */
export class ConfigurationError extends Error {}

export type Environment = z.infer<typeof schema>;

export function readEnvironment(source: NodeJS.ProcessEnv = process.env): Environment {
  for (const key of ['DEBUG', 'NODE_DEBUG', 'MONGODB_LOG_COMMAND', 'MONGODB_LOG_ALL']) {
    if (source[key]?.trim()) throw new ConfigurationError('Invalid server environment: ' + key);
  }
  if (source.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new ConfigurationError('Invalid server environment: NODE_TLS_REJECT_UNAUTHORIZED');
  // Hosting dashboards often keep an optional variable as an empty string.
  const optional = Object.fromEntries(Object.entries(source).filter(([key, value]) =>
    value?.trim() || !/^(?:MAIL_|SMTP_|RESEND_|ADMIN_NOTIFICATION_EMAILS$|TRUST_PROXY$)/.test(key)));
  const result = schema.safeParse({
    ...optional,
    FRONTEND_ORIGINS: source.FRONTEND_ORIGINS ?? (source.RENDER === 'true' ? source.RENDER_EXTERNAL_URL : undefined),
  });
  if (!result.success) {
    const keys = new Set(result.error.issues.map(issue => issue.path[0]));
    throw new ConfigurationError(`Invalid server environment: ${[...keys].join(', ')}`);
  }
  return result.data;
}
