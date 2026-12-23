import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  listDrafts,
  saveDraft,
  getDraft,
  deleteDraft,
  DRAFTS_KEY,
  LEGACY_DRAFT_KEY,
  LEGACY_DRAFT_ID,
} from '../../services/drafts';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('drafts store', () => {
  it('starts empty', async () => {
    expect(await listDrafts()).toEqual([]);
  });

  it('saves a new draft with a generated id and timestamp', async () => {
    const draft = await saveDraft({
      text: 'hello',
      mediaUris: ['file://a.jpg'],
      accountId: 'acc-1',
      platform: 'threads',
    });

    expect(draft.id).toBeTruthy();
    expect(draft.updatedAt).toBeTruthy();
    expect(await getDraft(draft.id)).toEqual(draft);
    expect(await listDrafts()).toHaveLength(1);
  });

  it('updates an existing draft in place', async () => {
    const draft = await saveDraft({ text: 'v1', mediaUris: [], accountId: null, platform: null });
    await saveDraft({ id: draft.id, text: 'v2', mediaUris: [], accountId: null, platform: null });

    const drafts = await listDrafts();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].text).toBe('v2');
  });

  it('lists drafts newest first', async () => {
    await saveDraft({ text: 'old', mediaUris: [], accountId: null, platform: null, updatedAt: '2026-01-01T00:00:00.000Z' });
    await saveDraft({ text: 'new', mediaUris: [], accountId: null, platform: null, updatedAt: '2026-02-01T00:00:00.000Z' });

    const drafts = await listDrafts();
    expect(drafts.map((d) => d.text)).toEqual(['new', 'old']);
  });

  it('deletes a draft', async () => {
    const draft = await saveDraft({ text: 'bye', mediaUris: [], accountId: null, platform: null });
    await deleteDraft(draft.id);
    expect(await getDraft(draft.id)).toBeNull();
    expect(await listDrafts()).toEqual([]);
  });

  it('migrates the legacy single draft into the list on first list', async () => {
    await AsyncStorage.setItem(
      LEGACY_DRAFT_KEY,
      JSON.stringify({
        content: 'legacy text',
        schedule: 'now',
        mediaUrls: [{ url: 'https://img/1.jpg', path: 'p', width: 1, height: 1 }],
        savedAt: '2026-03-01T00:00:00.000Z',
      })
    );

    const drafts = await listDrafts();

    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      id: LEGACY_DRAFT_ID,
      text: 'legacy text',
      mediaUris: ['https://img/1.jpg'],
      updatedAt: '2026-03-01T00:00:00.000Z',
    });
    expect(await AsyncStorage.getItem(LEGACY_DRAFT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(DRAFTS_KEY)).not.toBeNull();
  });

  it('ignores an empty legacy draft', async () => {
    await AsyncStorage.setItem(LEGACY_DRAFT_KEY, JSON.stringify({ content: '   ' }));
    expect(await listDrafts()).toEqual([]);
    expect(await AsyncStorage.getItem(LEGACY_DRAFT_KEY)).toBeNull();
  });

  it('recovers from corrupted storage', async () => {
    await AsyncStorage.setItem(DRAFTS_KEY, 'not json');
    expect(await listDrafts()).toEqual([]);
  });
});
