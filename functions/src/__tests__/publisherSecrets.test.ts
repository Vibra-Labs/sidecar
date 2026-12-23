import * as fs from 'fs';
import * as path from 'path';

const source: string = fs.readFileSync(path.join(__dirname, '../scheduler/publisher.ts'), 'utf8');

describe('publishScheduledPosts secrets', () => {
  it('binds SESSION_KEY so stored account tokens can be decrypted', () => {
    expect(source).toContain("defineSecret('SESSION_KEY')");
    expect(source).toMatch(/secrets:\s*\[[^\]]*sessionKey/);
  });

  it('binds RESEND_API_KEY and initializes the email service for failure emails', () => {
    expect(source).toContain("defineSecret('RESEND_API_KEY')");
    expect(source).toMatch(/secrets:\s*\[[^\]]*resendApiKey/);
    expect(source).toContain('initializeEmailService(resendApiKey.value())');
  });

  it('notifies the user when the Mastodon account is not found', () => {
    const branch: string = source.slice(source.indexOf('Mastodon account not found: '), source.indexOf('const mastodonHandle'));
    expect(branch).toContain('notifyPostFailure');
  });
});
