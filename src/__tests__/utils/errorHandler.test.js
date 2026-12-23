import {
  sanitizeErrorMessage,
  getErrorMessage,
  handleApiError,
  createErrorBoundaryInfo,
} from '../../utils/errorHandler';

const FALLBACK = 'Something went wrong. Please try again.';

const withCode = (message, code) => Object.assign(new Error(message), { code });

describe('sanitizeErrorMessage', () => {
  test.each([
    ['Firebase auth code', withCode('Firebase: Error (auth/user-not-found).', 'auth/user-not-found'), 'Account not found. Please check your email address.'],
    ['email in use', withCode('x', 'auth/email-already-in-use'), 'An account with this email already exists.'],
    ['network keyword in message', new Error('network request failed'), 'Network error. Please check your internet connection.'],
  ])('maps %s to a friendly message', (_label, error, expected) => {
    expect(sanitizeErrorMessage(error)).toBe(expected);
  });

  test.each([
    ['Firebase internals', 'Firebase internal error occurred'],
    ['tokens', 'Invalid token abc.def'],
    ['stack frames', 'TypeError in handler.js:42'],
    ['local hosts', 'connect ECONNREFUSED localhost:5001'],
    ['database details', 'Database password is admin123'],
  ])('hides %s behind the fallback', (_label, message) => {
    expect(sanitizeErrorMessage(new Error(message))).toBe(FALLBACK);
  });

  test('hides a sensitive message right after another sensitive message', () => {
    // A global (/g) regex keeps lastIndex between calls and used to miss the second match
    expect(sanitizeErrorMessage(new Error('Invalid token abc'))).toBe(FALLBACK);
    expect(sanitizeErrorMessage(new Error('token leak'))).toBe(FALLBACK);
  });

  test('passes safe messages through and strips error prefixes', () => {
    expect(sanitizeErrorMessage(new Error('Error: Post is too long'))).toBe('Post is too long');
    expect(sanitizeErrorMessage('Please pick a date')).toBe('Please pick a date');
  });

  test('uses the fallback for overly long or unrecognised errors', () => {
    expect(sanitizeErrorMessage(new Error('a'.repeat(200)), 'Custom')).toBe('Custom');
    expect(sanitizeErrorMessage({}, 'Custom')).toBe('Custom');
    expect(sanitizeErrorMessage(null)).toBe(FALLBACK);
  });
});

describe('handleApiError', () => {
  test.each([
    [401, 'Authentication required. Please sign in again.'],
    [403, 'Access denied. You do not have permission for this action.'],
    [429, 'Too many requests. Please wait and try again.'],
    [500, 'Server error. Please try again later.'],
    [418, 'Custom fallback'],
  ])('status %p -> %p', (status, expected) => {
    expect(handleApiError({ ok: false, status }, 'Custom fallback')).toBe(expected);
  });

  test('returns null for ok responses', () => {
    expect(handleApiError({ ok: true, status: 200 })).toBeNull();
  });
});

test('getErrorMessage prefers known types, then the custom message', () => {
  expect(getErrorMessage('rate-limit', 'ignored')).toBe('Too many requests. Please wait a moment and try again.');
  expect(getErrorMessage('nope', 'Custom')).toBe('Custom');
  expect(getErrorMessage('nope')).toBe(FALLBACK);
});

test('createErrorBoundaryInfo never exposes technical details outside development', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const info = createErrorBoundaryInfo(new Error('secret stack'), { componentStack: 'at App' });
  expect(info.shouldShow).toBe(false);
  expect(info.technicalDetails).toBeNull();
});
