import { pickInitialAccountId } from '../../utils/initialAccountSelection';

const ACCOUNTS = [
  { accountId: 'acc-1', isPrimary: false },
  { accountId: 'acc-2', isPrimary: true },
];

describe('pickInitialAccountId', () => {
  test('keeps a saved "All accounts" choice', () => {
    expect(pickInitialAccountId('all', ACCOUNTS)).toBe('all');
  });

  test('keeps a saved account that still exists', () => {
    expect(pickInitialAccountId('acc-1', ACCOUNTS)).toBe('acc-1');
  });

  test('falls back to the primary account when the saved one is gone', () => {
    expect(pickInitialAccountId('removed', ACCOUNTS)).toBe('acc-2');
  });

  test('falls back to the first account when none is primary', () => {
    expect(pickInitialAccountId(null, [{ accountId: 'x' }, { accountId: 'y' }])).toBe('x');
  });

  test('returns null when there are no accounts, even if "All accounts" was saved', () => {
    expect(pickInitialAccountId('all', [])).toBeNull();
  });
});
