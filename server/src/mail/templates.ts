import type { Order } from '../orders/model.js';

export type Content = { subject: string; text: string; html: string };
type Block = string | { code: string } | { items: Order['items']; totalMinor: number } | { facts: [string, string][] };

const shop = 'Shridhi Computech';
const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 });
export const reference = (id: string) => '#' + id.slice(0, 8).toUpperCase();

/** One layout for every email. All values are escaped here, so callers pass plain text. */
export function compose(subject: string, heading: string, blocks: Block[], action?: { label: string; url: string }): Content {
  const text = [heading, ...blocks.map(block => {
    if (typeof block === 'string') return block;
    if ('code' in block) return block.code;
    if ('facts' in block) return block.facts.map(([name, value]) => name + ': ' + value).join('\n');
    return [...block.items.map(i => `${i.quantity} x ${i.name} (${i.sku}) - ${rupees(i.lineTotalMinor)}`), 'Total: ' + rupees(block.totalMinor)].join('\n');
  }), ...(action ? [action.label + ': ' + action.url] : []), shop].join('\n\n');
  const cell = 'padding:10px 0;border-bottom:1px solid #e5e7eb;';
  const body = blocks.map(block => {
    if (typeof block === 'string') return `<p style="margin:0 0 16px">${escape(block).replaceAll('\n', '<br>')}</p>`;
    if ('code' in block) return `<p style="margin:0 0 16px;font:700 28px/1.3 monospace;letter-spacing:4px;color:#111827">${escape(block.code)}</p>`;
    if ('facts' in block) return `<table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 16px">${block.facts.map(([name, value]) =>
      `<tr><td style="${cell}color:#6b7280;width:35%;vertical-align:top">${escape(name)}</td><td style="${cell}">${escape(value).replaceAll('\n', '<br>')}</td></tr>`).join('')}</table>`;
    return `<table width="100%" style="border-collapse:collapse;margin:0 0 16px">${block.items.map(i =>
      `<tr><td style="${cell}">${escape(i.name)}<br><span style="color:#6b7280;font-size:13px">${escape(i.sku)} &middot; ${i.quantity} &times; ${rupees(i.unitPriceMinor)}</span></td><td align="right" style="${cell}white-space:nowrap">${rupees(i.lineTotalMinor)}</td></tr>`).join('')
    }<tr><td style="padding:12px 0"><strong>Total</strong></td><td align="right" style="padding:12px 0"><strong>${rupees(block.totalMinor)}</strong></td></tr></table>`;
  }).join('');
  const button = action ? `<p style="margin:24px 0 0"><a href="${escape(action.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#f59e0b;color:#17181c;font-weight:700;text-decoration:none">${escape(action.label)}</a></p>` : '';
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f3f4f6;font:15px/1.6 Arial,sans-serif;color:#1f2937"><table role="presentation" width="100%"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden"><tr><td style="background:#111827;color:#ffffff;padding:18px 24px;font-weight:700;font-size:18px">${shop}</td></tr><tr><td style="padding:24px"><h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#111827">${escape(heading)}</h1>${body}${button}</td></tr></table></td></tr></table></body></html>`;
  return { subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 200), text, html };
}

export const verificationCode = (name: string, code: string) => compose('Your verification code', 'Confirm your email address',
  [`Hello ${name}, enter this code to confirm your email address. It works once and expires in 10 minutes.`, { code },
    'If you did not create an account with us, you can ignore this email.']);
export const passwordCode = (name: string, code: string) => compose('Your password reset code', 'Reset your password',
  [`Hello ${name}, enter this code to choose a new password. It works once and expires in 10 minutes.`, { code },
    'If you did not ask for this, ignore this email. Your password has not changed. Never share this code with anyone, including our staff.']);
export const passwordChanged = (name: string) => compose('Your password was changed', 'Your password was changed',
  [`Hello ${name}, the password for your account was just changed and every device was signed out.`,
    'If this was not you, use "Forgot password" on the sign-in page straight away and contact us.']);
export const adminRecovery = (code: string) => compose('Administrator password recovery', 'Administrator password recovery',
  ['Someone asked to reset the password of this administrator account. Enter this code together with a code from your authenticator app. It works once and expires in 15 minutes.',
    { code }, 'If this was not you, do not share the code. Nothing has changed. Tell the person who manages the website.']);
export const adminRecoveryUnavailable = () => compose('Administrator password recovery', 'Recovery is not available online',
  ['Someone asked to reset the password of this administrator account. It has no two-step verification, so the password cannot be reset from the website.',
    'The person who manages the server can reset it with the reset-admin-password script.']);
export const adminPasswordReset = (email: string) => compose('Security notice: administrator password reset', 'An administrator password was reset',
  [`The password for ${email} was reset using the emailed code and a second factor. Every device was signed out.`,
    'If you did not expect this, ask the person who manages the server to reset the account at once.']);
export const accountStatus = (name: string, active: boolean) => active
  ? compose('Your account is active again', 'Your account is active again', [`Hello ${name}, you can sign in to your account again.`])
  : compose('Your account has been suspended', 'Your account has been suspended',
    [`Hello ${name}, your account has been suspended and you cannot sign in or place orders for now. Existing paid orders are not cancelled by this.`,
      'Contact the shop if you think this is a mistake.']);
