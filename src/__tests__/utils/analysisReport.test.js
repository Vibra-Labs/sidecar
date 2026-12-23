import { getAccountLabel } from '../../utils/analysisReport';

describe('getAccountLabel', () => {
  const accounts = [
    { accountId: 'a1', handle: 'sidecar', name: 'Sidecar HQ' },
    { accountId: 'a2', name: 'Brand page' },
    { accountId: 'a3', displayName: 'Display only' },
    { accountId: 'a4' },
  ];

  test('prefers the handle', () => {
    expect(getAccountLabel(accounts, 'a1')).toBe('sidecar');
  });

  test('falls back to name, then display name', () => {
    expect(getAccountLabel(accounts, 'a2')).toBe('Brand page');
    expect(getAccountLabel(accounts, 'a3')).toBe('Display only');
  });

  test('returns an empty string when nothing matches or has no label', () => {
    expect(getAccountLabel(accounts, 'a4')).toBe('');
    expect(getAccountLabel(accounts, 'missing')).toBe('');
    expect(getAccountLabel(accounts, undefined)).toBe('');
    expect(getAccountLabel(null, 'a1')).toBe('');
  });
});
