import { clearUnsetSecrets } from '../config/unsetSecrets';

describe('clearUnsetSecrets', () => {
  it('removes placeholders and keeps real values', () => {
    const env: NodeJS.ProcessEnv = { GEMINI_API_KEY: 'unset', RESEND_API_KEY: 'unset\n', OPENAI_API_KEY: 'real-key' };
    clearUnsetSecrets(env);
    expect(env).toEqual({ OPENAI_API_KEY: 'real-key' });
  });
});
