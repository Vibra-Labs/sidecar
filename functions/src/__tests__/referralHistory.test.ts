import { maskReferredUser, toReferralHistoryItem, ReferralHistoryRecord } from '../utils/referralHistory';

describe('maskReferredUser', () => {
  test.each([
    ['full name -> first name + last initial', 'Jane Doe', 'jane@example.com', 'Jane D.'],
    ['uses the last word as surname', 'Mary Ann Smith', undefined, 'Mary S.'],
    ['single-word name falls back to masked email', 'jdoe', 'jdoe@gmail.com', 'j***@gmail.com'],
    ['no name -> masked email', undefined, 'Bob.Smith@Company.io', 'B***@company.io'],
    ['trims whitespace', '  Ana   Lopez ', undefined, 'Ana L.'],
  ])('%s', (_label, displayName, email, expected) => {
    expect(maskReferredUser(displayName, email)).toBe(expected);
  });

  test.each([
    ['nothing usable', undefined, undefined],
    ['malformed email', undefined, 'not-an-email'],
    ['email with no local part', undefined, '@example.com'],
    ['non-string values', 42 as unknown as string, {} as unknown as string],
  ])('returns null for %s', (_label, displayName, email) => {
    expect(maskReferredUser(displayName, email)).toBeNull();
  });

  test('never contains the full email or local part', () => {
    const label = maskReferredUser(undefined, 'secretname@example.com');
    expect(label).not.toContain('secretname');
  });
});

describe('toReferralHistoryItem', () => {
  const base: ReferralHistoryRecord = {
    status: 'pending',
    date: new Date('2026-05-01T12:00:00Z'),
    rewardType: 'free_month',
    rewardCredited: false,
    displayName: 'Jane Doe',
    email: 'jane@example.com',
  };

  test.each([
    ['signed_up', 'signed_up'],
    ['pending', 'pending'],
    ['qualified', 'subscribed'],
    ['rewarded', 'rewarded'],
    ['rejected', 'not_eligible'],
    ['revoked', 'not_eligible'],
    ['something-new', 'pending'],
  ])('maps stored status %s to %s', (status, expected) => {
    expect(toReferralHistoryItem({ ...base, status }).status).toBe(expected);
  });

  test('only reports a reward once it has been credited', () => {
    expect(toReferralHistoryItem(base).rewardMonths).toBeNull();
    expect(toReferralHistoryItem({ ...base, status: 'rewarded', rewardCredited: true }).rewardMonths).toBe(1);
    expect(toReferralHistoryItem({ ...base, status: 'rewarded', rewardCredited: true, rewardType: 'free_year' }).rewardMonths).toBe(12);
  });

  test('returns only masked, non-identifying fields', () => {
    const item = toReferralHistoryItem(base);

    expect(item).toEqual({
      label: 'Jane D.',
      signedUpAt: '2026-05-01T12:00:00.000Z',
      status: 'pending',
      rewardMonths: null,
    });
    expect(JSON.stringify(item)).not.toContain('jane@example.com');
  });

  test('handles a missing date', () => {
    expect(toReferralHistoryItem({ ...base, date: null }).signedUpAt).toBeNull();
  });
});
