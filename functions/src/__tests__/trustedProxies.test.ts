import express, { Request } from 'express';
import request from 'supertest';
import { TRUSTED_PROXIES } from '../utils/trustedProxies';

// Resolve req.ip exactly the way Express does in production (proxy-addr with
// the compiled trust function), for a given socket peer and X-Forwarded-For.
function resolveIp(remoteAddress: string, xff?: string): string | undefined {
  const app = express();
  app.set('trust proxy', TRUSTED_PROXIES);
  const req = Object.create(app.request) as Request & { app: express.Application };
  Object.defineProperty(req, 'app', { value: app });
  Object.defineProperty(req, 'socket', { value: { remoteAddress } });
  Object.defineProperty(req, 'connection', { value: { remoteAddress } });
  req.headers = xff ? { 'x-forwarded-for': xff } : {};
  return req.ip;
}

describe('TRUSTED_PROXIES', () => {
  const CLOUD_RUN_PEER = '169.254.169.126'; // Cloud Run's link-local front end

  it('direct run.app call: ignores the client-supplied XFF entry', () => {
    expect(resolveIp(CLOUD_RUN_PEER, '9.9.9.1, 47.198.168.193')).toBe('47.198.168.193');
  });

  it('direct run.app call without spoofing resolves the real client', () => {
    expect(resolveIp(CLOUD_RUN_PEER, '47.198.168.193')).toBe('47.198.168.193');
  });

  it('via Firebase Hosting: skips the Hosting egress hop', () => {
    expect(resolveIp(CLOUD_RUN_PEER, '47.198.168.193, 66.102.8.235')).toBe('47.198.168.193');
  });

  // Exact X-Forwarded-For chains Firebase Hosting sent in production (2026-10-23)
  it.each([
    ['47.198.168.193,66.102.8.193', '47.198.168.193'],
    ['47.198.168.193,74.125.210.36', '47.198.168.193'],
    ['47.198.168.193,192.178.11.71', '47.198.168.193'],
    ['2606:4d80:1309:accf:954d:5b8d:a415:48e,66.102.8.39', '2606:4d80:1309:accf:954d:5b8d:a415:48e'],
    ['2606:4d80:1309:accf:954d:5b8d:a415:48e,192.178.11.3', '2606:4d80:1309:accf:954d:5b8d:a415:48e'],
  ])('via every observed Hosting egress range: %s resolves the visitor', (xff, expected) => {
    expect(resolveIp(CLOUD_RUN_PEER, xff)).toBe(expected);
  });

  it('via Firebase Hosting with a spoofed XFF: still the real client', () => {
    expect(resolveIp(CLOUD_RUN_PEER, '9.9.9.1, 47.198.168.193, 66.102.8.235')).toBe('47.198.168.193');
  });

  it('via Firebase Hosting with no client entry: falls back to the hop without throwing', () => {
    expect(() => resolveIp(CLOUD_RUN_PEER, '66.102.8.235')).not.toThrow();
    expect(resolveIp(CLOUD_RUN_PEER, '66.102.8.235')).toBe('66.102.8.235');
  });

  it('skips Google Front End hops', () => {
    expect(resolveIp(CLOUD_RUN_PEER, '47.198.168.193, 35.191.10.4, 130.211.1.9')).toBe('47.198.168.193');
  });

  it('does not trust Google Cloud customer ranges (rentable by anyone)', () => {
    // 34.x / 35.184-190 are GCE customer space; an attacker VM there must not be skipped
    expect(resolveIp(CLOUD_RUN_PEER, '9.9.9.1, 34.120.1.1')).toBe('34.120.1.1');
    expect(resolveIp(CLOUD_RUN_PEER, '9.9.9.1, 130.211.4.1')).toBe('130.211.4.1');
  });

  it('uses the socket address when there is no XFF header', () => {
    expect(resolveIp('47.198.168.193')).toBe('47.198.168.193');
  });

  it('does not walk XFF when the socket peer is untrusted', () => {
    expect(resolveIp('47.198.168.193', '9.9.9.1')).toBe('47.198.168.193');
  });

  it('works end-to-end through a real Express server', async () => {
    const app = express();
    app.set('trust proxy', TRUSTED_PROXIES);
    app.get('/ip', (req, res) => {
      res.json({ ip: req.ip });
    });

    const res = await request(app)
      .get('/ip')
      .set('X-Forwarded-For', '9.9.9.1, 47.198.168.193, 66.102.8.235');

    expect(res.body.ip).toBe('47.198.168.193');
  });
});
