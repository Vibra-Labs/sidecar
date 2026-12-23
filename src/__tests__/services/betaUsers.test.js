import { getDoc } from 'firebase/firestore';
import { checkBetaPremiumAccess, isBetaUser } from '../../services/betaUsers';

const snapshot = (data) => ({ exists: () => data !== undefined, data: () => data });

// checkBetaPremiumAccess grants free premium (BillingContext), so it must fail closed.
describe('checkBetaPremiumAccess', () => {
  test.each([
    ['premiumAccess === true', snapshot({ premiumAccess: true }), true],
    ['beta user without the flag', snapshot({}), false],
    ['truthy but not true flag', snapshot({ premiumAccess: 'yes' }), false],
    ['not a beta user', snapshot(undefined), false],
  ])('%s', async (_label, snap, expected) => {
    getDoc.mockResolvedValue(snap);
    expect(await checkBetaPremiumAccess('beta@example.com')).toBe(expected);
  });

  test('fails closed on Firestore errors', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    getDoc.mockRejectedValue(new Error('permission-denied'));
    expect(await checkBetaPremiumAccess('beta@example.com')).toBe(false);
  });

  test('does not query without an email', async () => {
    expect(await checkBetaPremiumAccess('')).toBe(false);
    expect(getDoc).not.toHaveBeenCalled();
  });
});

describe('isBetaUser', () => {
  test('is true only when a betaUsers doc exists', async () => {
    getDoc.mockResolvedValueOnce(snapshot({})).mockResolvedValueOnce(snapshot(undefined));
    expect(await isBetaUser('u1')).toBe(true);
    expect(await isBetaUser('u2')).toBe(false);
    expect(await isBetaUser(null)).toBe(false);
  });
});
