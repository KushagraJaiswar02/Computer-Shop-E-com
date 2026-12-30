import { accountConfig } from '../../config/account';
import { AddressInput, CardDetailsInput, LoginInput, PasswordInput, RegisterInput } from './contracts';

export type FieldErrors = Record<string, string>;
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const validPhone = (phone: string) => /^[+\d\s().-]+$/.test(phone) && phone.replace(/\D/g, '').length >= 7 && phone.replace(/\D/g, '').length <= 15;
function validateProfile(input: Pick<RegisterInput, 'name' | 'email'>): FieldErrors {
  const errors: FieldErrors = {};
  if (input.name.trim().length < 2 || input.name.trim().length > 80) errors.name = 'Enter a name between 2 and 80 characters.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(input.email))) errors.email = 'Enter a valid email address.';
  return errors;
}
export function validateLogin(input: LoginInput): FieldErrors {
  return { ...(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(input.email)) ? { email: 'Enter a valid email address.' } : {}), ...(!input.password ? { password: 'Enter your password.' } : {}) };
}
export function validateRegistration(input: RegisterInput, confirmPassword?: string): FieldErrors {
  const errors = validateProfile(input);
  if (!input.password.trim() || input.password.length < accountConfig.PASSWORD_MIN_LENGTH || input.password.length > 128) errors.password = `Use a password of ${accountConfig.PASSWORD_MIN_LENGTH} to 128 characters.`;
  if (confirmPassword !== undefined && input.password !== confirmPassword) errors.confirmPassword = 'Passwords do not match.';
  return errors;
}
export function validatePassword(input: PasswordInput): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.currentPassword) errors.currentPassword = 'Enter your current password.';
  if (!input.newPassword.trim() || input.newPassword.length < accountConfig.PASSWORD_MIN_LENGTH || input.newPassword.length > 128) errors.newPassword = `Use a password of ${accountConfig.PASSWORD_MIN_LENGTH} to 128 characters.`;
  if (input.currentPassword === input.newPassword) errors.newPassword = 'Choose a different password.';
  if (input.newPassword !== input.confirmPassword) errors.confirmPassword = 'Passwords do not match.';
  return errors;
}
export function validateAddress(input: AddressInput): FieldErrors {
  const errors: FieldErrors = {};
  for (const key of ['fullName', 'street', 'city', 'state'] as const) if (!input[key].trim()) errors[key] = 'This field is required.';
  if (!validPhone(input.phone)) errors.phone = 'Enter a valid phone number.';
  if (!/^[A-Za-z0-9 -]{3,12}$/.test(input.postalCode.trim())) errors.postalCode = 'Enter a valid postal code.';
  return errors;
}
export function requireValid(errors: FieldErrors) { const first = Object.values(errors)[0]; if (first) throw new Error(first); }
export function validateCardDetails(input: CardDetailsInput): FieldErrors {
  const errors: FieldErrors = {};
  if (input.cardholder.trim().length < 2 || input.cardholder.trim().length > 80) errors.cardholder = 'Enter a cardholder name between 2 and 80 characters.';
  if (!accountConfig.CARD_NETWORKS.includes(input.network)) errors.network = 'Choose a card network.';
  if (!/^\d{4}$/.test(input.last4)) errors.last4 = 'Enter only the last 4 digits.';
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(input.expiry)) errors.expiry = 'Use MM/YY, for example 12/29.';
  else {
    const [month, year] = input.expiry.split('/').map(Number);
    if (new Date(2000 + year, month, 1).getTime() <= Date.now()) errors.expiry = 'Enter a future expiry date.';
  }
  return errors;
}
export type PasswordStrength = {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barClass: string;
  textClass: string;
};

export function getPasswordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: '', barClass: 'bg-border', textClass: 'text-muted' };
  const min = accountConfig.PASSWORD_MIN_LENGTH;
  if (password.length < min) {
    return {
      score: 1,
      label: `Too short (${password.length}/${min} characters minimum)`,
      barClass: 'bg-danger',
      textClass: 'text-danger-ink',
    };
  }
  let variety = 0;
  if (/[a-z]/.test(password)) variety++;
  if (/[A-Z]/.test(password)) variety++;
  if (/\d/.test(password)) variety++;
  if (/[^a-zA-Z0-9]/.test(password)) variety++;

  if (password.length >= 12 && variety >= 3) {
    return { score: 4, label: 'Strong password', barClass: 'bg-success', textClass: 'text-success-ink' };
  }
  if (password.length >= 10 && variety >= 2) {
    return { score: 3, label: 'Medium — good, adding symbols or length makes it stronger', barClass: 'bg-primary', textClass: 'text-accent dark:text-primary' };
  }
  if (variety >= 3) {
    return { score: 3, label: 'Medium — good, longer passwords are stronger', barClass: 'bg-primary', textClass: 'text-accent dark:text-primary' };
  }
  if (variety === 2) {
    return { score: 2, label: 'Weak — accepted, but consider mixing uppercase, numbers, or symbols', barClass: 'bg-warning', textClass: 'text-warning-ink' };
  }
  return { score: 1, label: 'Weak — accepted, but easily guessed; try adding numbers or symbols', barClass: 'bg-warning', textClass: 'text-warning-ink' };
}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';
export function safeReturnTo(value: string | null | undefined) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f]/.test(value) || /^\/(?:login|register|verify-email|forgot-password|admin-recovery)(?:[/?#]|$)|^\/auth\//i.test(value)) return '/account';
  return value;
}
