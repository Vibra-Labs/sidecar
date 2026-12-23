import { calculatePasswordStrength, getPasswordStrengthLevel } from '../../utils/passwordStrength';

describe('calculatePasswordStrength', () => {
  test('scores an empty password as 0', () => {
    expect(calculatePasswordStrength('')).toBe(0);
  });

  test('scores a lowercase-only short password low', () => {
    expect(calculatePasswordStrength('abc')).toBe(15);
  });

  test('scores an 8-char mixed password with a digit', () => {
    expect(calculatePasswordStrength('Abcdefg1')).toBe(75);
  });

  test('caps at 100', () => {
    expect(calculatePasswordStrength('Abcdefghijk1!')).toBe(100);
  });
});

describe('getPasswordStrengthLevel', () => {
  test.each([
    [0, 'Weak', 'var(--danger)'],
    [29, 'Weak', 'var(--danger)'],
    [30, 'Fair', 'var(--warning)'],
    [59, 'Fair', 'var(--warning)'],
    [60, 'Good', 'var(--accent)'],
    [79, 'Good', 'var(--accent)'],
    [80, 'Strong', 'var(--success)'],
    [100, 'Strong', 'var(--success)'],
  ])('strength %i is %s', (strength, label, color) => {
    expect(getPasswordStrengthLevel(strength)).toEqual({ label, color });
  });
});
