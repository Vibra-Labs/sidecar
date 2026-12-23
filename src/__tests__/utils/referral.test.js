import {
  captureReferralCode,
  applyPendingReferral,
  isNewlyCreatedUser,
  REFERRAL_STORAGE_KEY,
} from '../../utils/referral';
import referralService from '../../services/referralService';

jest.mock('../../services/referralService', () => ({ __esModule: true, default: { applyCode: jest.fn() } }));

// Global test setup replaces sessionStorage with jest.fn stubs; back them with a Map here.
const installSessionStorage = () => {
  const store = new Map();
  window.sessionStorage.getItem.mockImplementation((key) => (store.has(key) ? store.get(key) : null));
  window.sessionStorage.setItem.mockImplementation((key, value) => store.set(key, String(value)));
  window.sessionStorage.removeItem.mockImplementation((key) => store.delete(key));
};

describe('referral utils', () => {
  beforeEach(installSessionStorage);

  test.each([
    ['?mode=signup', null],
    ['?ref=%20', null],
    [`?ref=${'A'.repeat(65)}`, null],
    [`?ref=${'A'.repeat(64)}`, 'A'.repeat(64)],
    ['?ref=%20ABC123%20', 'ABC123'],
  ])('captureReferralCode(%p) stores %p', (search, expected) => {
    captureReferralCode(search);
    expect(sessionStorage.getItem(REFERRAL_STORAGE_KEY)).toBe(expected);
  });

  test('applies the pending code once, then forgets it', async () => {
    referralService.applyCode.mockResolvedValue({ success: true });
    captureReferralCode('?ref=ABC123');

    await applyPendingReferral();
    await applyPendingReferral();

    expect(referralService.applyCode).toHaveBeenCalledTimes(1);
    expect(referralService.applyCode).toHaveBeenCalledWith('ABC123');
    expect(sessionStorage.getItem(REFERRAL_STORAGE_KEY)).toBeNull();
  });

  test('a rejected code never breaks signup and is not retried', async () => {
    referralService.applyCode.mockRejectedValue(new Error('Self-referral'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    captureReferralCode('?ref=ABC123');

    await expect(applyPendingReferral()).resolves.toBeUndefined();

    expect(sessionStorage.getItem(REFERRAL_STORAGE_KEY)).toBeNull();
  });

  test('does nothing without a pending code', async () => {
    await applyPendingReferral();
    expect(referralService.applyCode).not.toHaveBeenCalled();
  });

  test('detects a first-time sign-in', () => {
    const t = 'Thu, 23 Oct 2026 10:00:00 GMT';
    expect(isNewlyCreatedUser({ metadata: { creationTime: t, lastSignInTime: t } })).toBe(true);
    expect(isNewlyCreatedUser({ metadata: { creationTime: t, lastSignInTime: 'Fri, 24 Oct 2026 10:00:00 GMT' } })).toBe(false);
    expect(isNewlyCreatedUser({ metadata: {} })).toBe(false);
    expect(isNewlyCreatedUser(null)).toBe(false);
  });
});
