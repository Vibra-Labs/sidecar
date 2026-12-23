import { PlanLimitError } from './errors';

export interface AuthErrorDisplay {
  title: string;
  message: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** JSON that is safe to embed inside an inline <script> block. */
function toScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/**
 * Page shown in the OAuth popup when connecting fails. Tells the opener window
 * what went wrong (the app shows it as a notification) and then closes.
 * `htmlMessage` is rendered as HTML, so escape any untrusted text before passing it in.
 */
export function createErrorPage(title: string, htmlMessage: string): string {
  const payload = toScriptJson({
    type: 'THREADS_AUTH_ERROR',
    error: title,
    message: stripTags(htmlMessage),
  });
  const redirectError = toScriptJson(`${title}: ${stripTags(htmlMessage)}`);

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Authentication Error</title>
    </head>
    <body>
      <div style="text-align: center; padding: 40px; font-family: Arial, sans-serif;">
        <h1 style="color: red;">❌ ${escapeHtml(title)}</h1>
        <p>${htmlMessage}</p>
        <p id="message">This window will close automatically...</p>
      </div>
      <script>
        var payload = ${payload};
        // Check if we're in a popup (has opener) or direct navigation (mobile)
        if (window.opener) {
          // Desktop popup: Send error to parent and close
          window.opener.postMessage(payload, '*');

          setTimeout(function () {
            window.close();
          }, 2000);
        } else {
          // Mobile direct navigation: Show error and redirect back
          document.getElementById('message').textContent = 'Redirecting back to app...';

          setTimeout(function () {
            window.location.href = '/app/dashboard?auth_error=' + encodeURIComponent(${redirectError});
          }, 3000);
        }
      </script>
    </body>
    </html>
  `;
}

export interface ConnectedAccount {
  handle: string;
  displayName: string;
  threadsUserId: string;
}

/**
 * Page shown after a successful OAuth connection. In a popup it tells the opener
 * which account connected and closes; otherwise it redirects back to the dashboard.
 * Profile values come from Threads, so they are embedded as JSON and HTML-escaped.
 */
export function createSuccessPage(account: ConnectedAccount): string {
  const payload = toScriptJson({
    type: 'THREADS_AUTH_SUCCESS',
    account: { handle: account.handle, displayName: account.displayName, id: account.threadsUserId },
  });

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Authentication Successful</title>
    </head>
    <body>
      <div style="text-align: center; padding: 40px; font-family: Arial, sans-serif;">
        <h1 style="color: green;">✅ Authentication Successful!</h1>
        <p>Connected account: <strong>${escapeHtml(account.handle)}</strong></p>
        <p id="message">This window will close automatically...</p>
      </div>
      <script>
        var payload = ${payload};
        // Check if we're in a popup (has opener) or direct navigation (mobile)
        if (window.opener) {
          // Desktop popup: Send message to parent and close
          window.opener.postMessage(payload, '*');

          setTimeout(function () {
            window.close();
          }, 1500);
        } else {
          // Direct navigation: Redirect back to dashboard
          document.getElementById('message').textContent = 'Redirecting to dashboard...';

          setTimeout(function () {
            window.location.href = '/app/dashboard?threads_auth=success';
          }, 1500);
        }
      </script>
    </body>
    </html>
  `;
}

/** Turns whatever the OAuth callback threw into something the user can act on. */
export function getAuthErrorDisplay(error: unknown): AuthErrorDisplay {
  if (error instanceof PlanLimitError) {
    return { title: 'Account Limit Reached', message: error.message };
  }

  const reason = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const detail = reason ? ` (${reason.slice(0, 200)})` : '';
  return {
    title: 'Connection Failed',
    message: `We couldn't finish connecting your account${detail}. Please try again, and contact support if it keeps happening.`,
  };
}
