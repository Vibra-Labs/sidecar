import { buildTelegramMessageUrl } from '../utils/telegramLinks';

describe('buildTelegramMessageUrl', () => {
  it.each([
    ['public channel by username', '@mychannel', undefined, 'https://t.me/mychannel/5'],
    ['stored username wins over numeric id', '-1001234567890', 'mychannel', 'https://t.me/mychannel/5'],
    ['private channel (-100 id)', '-1001234567890', undefined, 'https://t.me/c/1234567890/5'],
    ['private channel numeric id', -1001234567890, undefined, 'https://t.me/c/1234567890/5'],
  ])('%s', (_label: string, channelId: string | number, username: string | undefined, expected: string) => {
    expect(buildTelegramMessageUrl(channelId, 5, username)).toBe(expected);
  });
});
