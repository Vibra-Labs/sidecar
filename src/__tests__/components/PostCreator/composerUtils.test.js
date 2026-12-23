import { getTightestLimit, getSelectedNetworks } from '../../../components/PostCreator/composerUtils';

describe('getTightestLimit', () => {
  it('returns null when no network is selected', () => {
    expect(getTightestLimit([])).toBeNull();
    expect(getTightestLimit(undefined)).toBeNull();
  });

  it('picks the network with the smallest character limit', () => {
    const limits = [
      { channelType: 'threads', name: 'Threads', maxLength: 500 },
      { channelType: 'bluesky', name: 'Bluesky', maxLength: 300 },
      { channelType: 'instagram', name: 'Instagram', maxLength: 2200 },
    ];
    expect(getTightestLimit(limits)).toEqual(limits[1]);
  });

  it('keeps the first network on a tie', () => {
    const limits = [
      { channelType: 'threads', name: 'Threads', maxLength: 500 },
      { channelType: 'mastodon', name: 'Mastodon', maxLength: 500 },
    ];
    expect(getTightestLimit(limits).channelType).toBe('threads');
  });
});

describe('getSelectedNetworks', () => {
  it('lists each selected network once, in account order', () => {
    const accounts = [
      { accountId: 'a', channelType: 'threads' },
      { accountId: 'b', channelType: 'bluesky' },
      { accountId: 'c', channelType: 'threads' },
    ];
    expect(getSelectedNetworks(accounts)).toEqual(['threads', 'bluesky']);
  });

  it('returns an empty list for no accounts', () => {
    expect(getSelectedNetworks([])).toEqual([]);
  });
});
