import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Format currency in Indian Rupees (INR) for realistic computer hardware storefront pricing.
 * Example: 84990 -> ₹84,990
 */
export function formatPrice(price: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(price);
}

/** Every date is shown in the shop's time zone, whatever the viewer's device is set to. */
const inIndia = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options });
  return (value: string | number | Date) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : format.format(date);
  };
};
export const formatDate = inIndia({ year: 'numeric', month: 'short', day: 'numeric' });
export const formatDateTime = inIndia({ year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const formatShortDateTime = inIndia({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const formatTime = inIndia({ hour: 'numeric', minute: '2-digit' });
