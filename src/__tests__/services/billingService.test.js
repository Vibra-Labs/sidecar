import billingService from '../../services/billingService';
import { auth } from '../../firebase';

const okResponse = (body) => ({ ok: true, status: 200, json: jest.fn().mockResolvedValue(body) });

describe('billingService.getStatus', () => {
  beforeEach(() => {
    auth.currentUser = { getIdToken: jest.fn().mockResolvedValue('token') };
    global.fetch = jest.fn().mockResolvedValue(okResponse({ subscription: { status: 'active' } }));
    window.sessionStorage.getItem.mockReturnValue(null);
  });

  afterEach(() => {
    auth.currentUser = null;
  });

  test('sends the impersonation session so admins see the customer plan', async () => {
    window.sessionStorage.getItem.mockImplementation((key) =>
      key === 'impersonation' ? JSON.stringify({ sessionId: 'session-9' }) : null
    );

    await billingService.getStatus();

    const { headers } = global.fetch.mock.calls[0][1];
    expect(headers['x-impersonation-session']).toBe('session-9');
    expect(headers.Authorization).toBe('Bearer token');
  });

  test('omits the header otherwise', async () => {
    await billingService.getStatus();
    expect(global.fetch.mock.calls[0][1].headers).not.toHaveProperty('x-impersonation-session');
  });
});
