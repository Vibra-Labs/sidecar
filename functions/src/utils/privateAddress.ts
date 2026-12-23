import { isIPv4, isIPv6 } from 'net';

/**
 * True for loopback, private, link-local and other internal IP literals (SSRF guard).
 * `hostname` is URL.hostname, so IPv6 arrives in brackets and numeric IPv4 forms
 * (e.g. 2130706433) are already normalised to dotted form.
 */
export function isPrivateIpAddress(hostname: string): boolean {
  const host: string = hostname.replace(/^\[|\]$/g, '').toLowerCase();

  if (isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 0 ||                          // 0.0.0.0/8
      a === 10 ||                              // 10.0.0.0/8
      a === 127 ||                             // loopback
      (a === 100 && b >= 64 && b <= 127) ||    // 100.64.0.0/10 carrier-grade NAT
      (a === 169 && b === 254) ||              // link-local / cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||     // 172.16.0.0/12
      (a === 192 && b === 168);                // 192.168.0.0/16
  }

  if (isIPv6(host)) {
    // ::, ::1, IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible addresses
    if (host.startsWith('::')) {
      return true;
    }
    const firstHextet: number = parseInt(host.split(':')[0], 16);
    return (firstHextet & 0xfe00) === 0xfc00 ||  // fc00::/7 unique local
      (firstHextet & 0xffc0) === 0xfe80;         // fe80::/10 link-local
  }

  return false;
}
