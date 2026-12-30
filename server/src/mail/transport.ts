import nodemailer from 'nodemailer';
import type { Environment } from '../config/env.js';

export type MailMessage = { to: string; subject: string; text: string; html: string;
  /** Stable for every attempt at the same email, so a provider can drop a repeat. */
  key: string };
export interface MailTransport { send(message: MailMessage): Promise<void> }

/** Permanent failures are not retried. The message is safe to store: it never holds the recipient or the content. */
export class MailError extends Error {
  constructor(message: string, readonly permanent = false) { super(message); }
}

function smtp(env: Environment): MailTransport {
  const port = env.SMTP_PORT ?? 587;
  const client = nodemailer.createTransport({ host: env.SMTP_HOST!, port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: env.SMTP_USER!, pass: env.SMTP_PASSWORD! },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000, disableFileAccess: true, disableUrlAccess: true });
  return { async send({ key, ...message }) {
    try {
      await client.sendMail({ ...message, from: env.MAIL_FROM!, replyTo: env.MAIL_REPLY_TO,
        messageId: '<' + key.replace(/[^A-Za-z0-9_-]/g, '.') + '@' + new URL(env.FRONTEND_ORIGINS[0]).hostname + '>' });
    } catch (error) {
      const failure = error as { responseCode?: number; code?: string };
      // Bad credentials are a configuration fault: keep the email until they are corrected.
      throw new MailError('SMTP ' + (failure.responseCode ?? failure.code ?? 'failure'),
        (failure.responseCode ?? 0) >= 550 && failure.code !== 'EAUTH');
    }
  } };
}

function resend(env: Environment): MailTransport {
  return { async send({ key, ...message }) {
    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify({ ...message, from: env.MAIL_FROM, ...(env.MAIL_REPLY_TO && { reply_to: env.MAIL_REPLY_TO }) }) });
    } catch { throw new MailError('Mail provider unreachable'); }
    await response.body?.cancel();
    if (!response.ok) throw new MailError('Mail provider answered ' + response.status, [400, 422].includes(response.status));
  } };
}

/** Development only: readEnvironment refuses it in production, because it prints one-time codes. */
const log: MailTransport = { async send({ to, subject, text }) { console.info(`\n--- email to ${to}: ${subject}\n${text}\n---`); } };

export function createMailTransport(env: Environment): MailTransport | null {
  if (env.MAIL_PROVIDER === 'smtp') return smtp(env);
  if (env.MAIL_PROVIDER === 'resend') return resend(env);
  return env.MAIL_PROVIDER === 'log' || env.NODE_ENV === 'development' ? log : null;
}
