import { z } from 'zod';

// Timestamps are stored in UTC. Dates typed by staff mean calendar days in India, which has one
// offset all year. Midnight IST is 18:30 UTC on the previous day.
export const businessTimeZone = 'Asia/Kolkata';
const dayMs = 86400000, offsetMs = 5.5 * 3600000;

export const businessDate = z.iso.date();
export const startOfBusinessDay = (date: string) => new Date(date + 'T00:00:00.000+05:30');
export const businessToday = (now = new Date()) => new Date(+now + offsetMs).toISOString().slice(0, 10);
export const daysBefore = (date: string, days: number) => new Date(Date.parse(date + 'T00:00:00.000Z') - days * dayMs).toISOString().slice(0, 10);

/** Both ends are inclusive calendar days. Undefined when neither is given. */
export function businessRange(from?: string, to?: string) {
  if (!from && !to) return undefined;
  return { ...(from && { $gte: startOfBusinessDay(from) }), ...(to && { $lt: new Date(+startOfBusinessDay(to) + dayMs) }) };
}
