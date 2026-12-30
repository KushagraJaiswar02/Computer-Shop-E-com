import { isIP } from 'node:net';

/** Published at https://www.cloudflare.com/ips/. 2a06:98c0::/29 is left out on purpose: Cloudflare Workers
 *  send requests from it, so anyone could use one to put a false address in X-Forwarded-For. */
const cloudflare = ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14',
  '172.64.0.0/13', '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2c0f:f248::/32'];
const names: Record<string, string[]> = { private: ['loopback', 'linklocal', 'uniquelocal', '100.64.0.0/10'], cloudflare };

/** Express reads X-Forwarded-For from the right and stops at the first address outside this list, so the
 *  result does not depend on the number of proxies and an entry added by the visitor is never reached. */
export function parseTrustedProxies(value: string): string[] | null {
  const parts = value.split(',').map(part => part.trim());
  const result = parts.map(part => {
    if (names[part]) return names[part];
    const [address, bits, ...rest] = part.split('/'), family = isIP(address);
    if (!family || rest.length || (bits !== undefined && !(/^\d{1,3}$/.test(bits) && +bits > 0 && +bits <= (family === 4 ? 32 : 128)))) return null;
    return [part];
  });
  return result.includes(null) ? null : result.flat() as string[];
}
