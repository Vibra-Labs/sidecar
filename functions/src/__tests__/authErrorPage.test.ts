import { createErrorPage, createSuccessPage, escapeHtml, getAuthErrorDisplay } from '../utils/authErrorPage';
import { PlanLimitError } from '../utils/errors';

const extractPayload = (html: string): Record<string, string> => {
  const match = html.match(/var payload = (.*);\n/);
  if (!match) throw new Error('payload not found in error page');
  return JSON.parse(match[1]);
};

describe('createErrorPage', () => {
  test('posts a parseable payload even when the message has quotes', () => {
    const html = createErrorPage('Account Limit Reached', "You've reached your plan's limit");
    const payload = extractPayload(html);

    expect(payload.type).toBe('THREADS_AUTH_ERROR');
    expect(payload.error).toBe('Account Limit Reached');
    expect(payload.message).toBe("You've reached your plan's limit");
  });

  test('cannot be broken out of the script block by an escaped message', () => {
    const html = createErrorPage('Oops', escapeHtml('</script><script>alert(1)</script>'));

    expect(html.match(/<\/script>/g)).toHaveLength(1);
  });

  test('escapes the title in the page body', () => {
    const html = createErrorPage('<img src=x>', 'message');

    expect(html).not.toContain('<img src=x>');
  });

  test('sends plain text to the app when the body message is HTML', () => {
    const html = createErrorPage('Config', 'Fix <strong>this</strong><br/>now');

    expect(extractPayload(html).message).toBe('Fix this now');
  });
});

describe('createSuccessPage', () => {
  const account = { handle: "ed'gar", displayName: "Ed \"The\" O'Brien\nJr", threadsUserId: '123' };

  test('posts a parseable payload even when the profile has quotes and line breaks', () => {
    const payload = extractPayload(createSuccessPage(account));

    expect(payload).toEqual({
      type: 'THREADS_AUTH_SUCCESS',
      account: { handle: account.handle, displayName: account.displayName, id: '123' },
    });
  });

  test('shows the handle escaped and cannot be broken out of the script block', () => {
    const html = createSuccessPage({ ...account, handle: '</script><b>x' });

    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toContain('<b>x');
  });

  test('closes the popup or falls back to the dashboard', () => {
    const html = createSuccessPage(account);

    expect(html).toContain('window.close()');
    expect(html).toContain('/app/dashboard?threads_auth=success');
  });
});

describe('getAuthErrorDisplay', () => {
  test('explains a plan limit using the error message', () => {
    const error = new PlanLimitError('Free users are limited to 1 Threads account.');

    expect(getAuthErrorDisplay(error)).toEqual({
      title: 'Account Limit Reached',
      message: 'Free users are limited to 1 Threads account.',
    });
  });

  test('shows the reason for any other error instead of a generic message', () => {
    const display = getAuthErrorDisplay(new Error('Firestore unavailable'));

    expect(display.title).toBe('Connection Failed');
    expect(display.message).toContain('Firestore unavailable');
    expect(display.message).toMatch(/try again/i);
  });

  test('copes with non-Error values', () => {
    expect(getAuthErrorDisplay('boom').message).toContain('boom');
    expect(getAuthErrorDisplay(undefined).title).toBe('Connection Failed');
  });
});
