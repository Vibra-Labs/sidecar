import channelApiService, { CHANNEL_TYPES } from '../../services/channelApi';
import threadsApiService from '../../services/threadsApi';
import blueskyApiService from '../../services/blueskyApi';
import facebookApiService from '../../services/facebookApi';
import instagramApiService from '../../services/instagramApi';
import mastodonApiService from '../../services/mastodonApi';
import telegramApiService from '../../services/telegramApi';

describe('channelApiService.getAllAccounts', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(threadsApiService, 'getAccounts').mockResolvedValue({
      accounts: [{ accountId: 'th1', handle: 'thread_user' }],
      limits: { current: 1, limit: 3, canAddMore: true },
    });
    jest.spyOn(blueskyApiService, 'getAccounts').mockResolvedValue({ accounts: [{ id: 'bs1', handle: 'me.bsky.social' }] });
    jest.spyOn(facebookApiService, 'getPages').mockResolvedValue({ pages: [{ id: 'fb1', name: 'My Page', pictureUrl: 'pic' }] });
    jest.spyOn(instagramApiService, 'getAccounts').mockResolvedValue({ accounts: [{ id: 'ig1', username: 'insta' }] });
    jest.spyOn(mastodonApiService, 'getAccounts').mockResolvedValue({ accounts: [{ id: 'ma1', username: 'toot', instance: 'mastodon.social' }] });
    jest.spyOn(telegramApiService, 'getAccounts').mockResolvedValue({
      accounts: [{ id: 'tg1', botUsername: 'my_bot', channelTitle: 'My Channel' }],
      limits: { current: 1, limit: 2, canAddMore: true },
    });
  });

  afterEach(() => jest.restoreAllMocks());

  test('normalises every platform to { accountId, channelType, handle }', async () => {
    const { accounts, byChannel } = await channelApiService.getAllAccounts();

    expect(accounts.map(({ accountId, channelType, handle }) => ({ accountId, channelType, handle }))).toEqual([
      { accountId: 'th1', channelType: CHANNEL_TYPES.THREADS, handle: 'thread_user' },
      { accountId: 'bs1', channelType: CHANNEL_TYPES.BLUESKY, handle: 'me.bsky.social' },
      { accountId: 'fb1', channelType: CHANNEL_TYPES.FACEBOOK, handle: 'My Page' },
      { accountId: 'ig1', channelType: CHANNEL_TYPES.INSTAGRAM, handle: 'insta' },
      { accountId: 'ma1', channelType: CHANNEL_TYPES.MASTODON, handle: 'toot' },
      { accountId: 'tg1', channelType: CHANNEL_TYPES.TELEGRAM, handle: 'my_bot' },
    ]);
    expect(byChannel[CHANNEL_TYPES.MASTODON][0].instance).toBe('mastodon.social');
    expect(byChannel[CHANNEL_TYPES.TELEGRAM][0].displayName).toBe('My Channel');
  });

  test('includes Telegram limits', async () => {
    const { limits } = await channelApiService.getAllAccounts();
    expect(limits[CHANNEL_TYPES.TELEGRAM]).toEqual({ current: 1, limit: 2, canAddMore: true });
  });

  test('one failing platform does not hide the others', async () => {
    blueskyApiService.getAccounts.mockRejectedValue(new Error('Bluesky down'));
    facebookApiService.getPages.mockRejectedValue(new Error('FB down'));

    const { accounts, limits } = await channelApiService.getAllAccounts();

    expect(accounts.map((a) => a.accountId)).toEqual(['th1', 'ig1', 'ma1', 'tg1']);
    expect(limits[CHANNEL_TYPES.BLUESKY]).toEqual({ current: 0, limit: 1, canAddMore: true });
  });
});

describe('channelApiService routing', () => {
  afterEach(() => jest.restoreAllMocks());

  test.each(['getAccountsByChannel', 'disconnectAccount', 'setPrimaryAccount', 'syncPosts'])(
    '%s rejects unsupported channels',
    async (method) => {
      await expect(channelApiService[method]('myspace', 'acc')).rejects.toThrow('Unsupported channel type');
    }
  );

  test('disconnecting a Facebook account disconnects the page', async () => {
    const spy = jest.spyOn(facebookApiService, 'disconnectPage').mockResolvedValue({ success: true });
    await channelApiService.disconnectAccount(CHANNEL_TYPES.FACEBOOK, 'page-1');
    expect(spy).toHaveBeenCalledWith('page-1');
  });

  test.each([
    [CHANNEL_TYPES.THREADS, 500],
    [CHANNEL_TYPES.BLUESKY, 300],
    [CHANNEL_TYPES.MASTODON, 500],
    [CHANNEL_TYPES.TELEGRAM, 4096],
    ['unknown', 500],
  ])('max post length for %s is %p', (channel, max) => {
    expect(channelApiService.getMaxPostLength(channel)).toBe(max);
  });
});
