/**
 * Proxies whose X-Forwarded-For entries we trust when resolving req.ip.
 *
 * Express (proxy-addr) walks X-Forwarded-For from the right and returns the
 * first address NOT in this list, so a client can prepend whatever it wants
 * without affecting the result. Only list hops that we know sit in front of
 * the function and that an attacker cannot rent:
 *
 * - loopback / linklocal / uniquelocal: Cloud Run's front end connects to the
 *   container from 169.254.x.x; local emulator traffic is loopback.
 * - 35.191.0.0/16, 130.211.0.0/22: Google Front End / load balancer ranges
 *   (not in cloud.json, i.e. not assignable to Google Cloud customers).
 * - 66.102.0.0/20, 74.125.0.0/16, 192.178.0.0/15: Firebase Hosting's egress
 *   to Cloud Run. Measured on 2026-10-23 with ~40 requests through sidecar.bz
 *   and your-project-id.web.app: the last X-Forwarded-For hop was always in one
 *   of these (66.102.8.x, 74.125.210.x, 192.178.11.x). Hosting puts the real
 *   visitor IP just before that hop and drops any client-supplied XFF.
 *   All three are in goog.json and not in cloud.json (Google-owned, not
 *   rentable by Google Cloud customers).
 *
 * Residual risk: another Google service that egresses from these blocks and
 * lets its user set X-Forwarded-For could still pick its own key. Per-IP limits
 * are best effort; costly endpoints also have Firestore-backed global caps.
 *
 * Verified against https://www.gstatic.com/ipranges/goog.json and cloud.json
 * on 2026-10-23. Do NOT add Google Cloud customer ranges (cloud.json).
 * If Hosting adds new egress ranges, per-IP limits through the site degrade
 * (keys become the Hosting IP); re-measure and extend this list.
 */
export const TRUSTED_PROXIES: string[] = [
  'loopback',
  'linklocal',
  'uniquelocal',
  '35.191.0.0/16',
  '130.211.0.0/22',
  '66.102.0.0/20',
  '74.125.0.0/16',
  '192.178.0.0/15',
];
