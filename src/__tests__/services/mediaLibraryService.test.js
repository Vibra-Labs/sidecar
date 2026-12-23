import { deleteObject } from 'firebase/storage';
import mediaLibraryService from '../../services/mediaLibraryService';
import { auth } from '../../firebase';

jest.mock('firebase/storage', () => ({ ref: jest.fn(), deleteObject: jest.fn() }));

const ok = (body = {}) => ({ ok: true, json: jest.fn().mockResolvedValue(body) });
const fail = (body = {}) => ({ ok: false, json: jest.fn().mockResolvedValue(body) });

describe('mediaLibraryService', () => {
  beforeEach(() => {
    auth.currentUser = { getIdToken: jest.fn().mockResolvedValue('token') };
    global.fetch = jest.fn();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    auth.currentUser = null;
  });

  test('refuses to call the API when signed out', async () => {
    auth.currentUser = null;
    await expect(mediaLibraryService.getMediaLibrary()).rejects.toThrow('User not authenticated');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('getMediaLibrary sends only the filters that are set', async () => {
    global.fetch.mockResolvedValue(ok({ data: [{ id: 'v1' }], hasMore: true }));

    const result = await mediaLibraryService.getMediaLibrary({
      folderId: '',
      contentType: 'video',
      isEvergreen: false,
      limit: 10,
      startAfter: 'cursor',
    });

    const url = new URL(global.fetch.mock.calls[0][0], 'http://localhost');
    expect(url.searchParams.has('folderId')).toBe(false);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      contentType: 'video',
      isEvergreen: 'false',
      limit: '10',
      startAfter: 'cursor',
    });
    expect(result).toEqual({ items: [{ id: 'v1' }], hasMore: true });
  });

  test.each([
    ['registerMedia', () => mediaLibraryService.registerMedia({})],
    ['updateMediaItem', () => mediaLibraryService.updateMediaItem('m1', {})],
    ['createFolder', () => mediaLibraryService.createFolder('Videos')],
  ])('%s surfaces the server error message', async (_name, call) => {
    global.fetch.mockResolvedValue(fail({ error: 'Media limit reached' }));
    await expect(call()).rejects.toThrow('Media limit reached');
  });

  describe('deleteMediaItem', () => {
    test('still deletes the library record when the storage delete fails', async () => {
      deleteObject.mockRejectedValue(new Error('storage down'));
      global.fetch.mockResolvedValue(ok({ success: true }));

      await expect(mediaLibraryService.deleteMediaItem('m1', 'users/u1/v.mp4')).resolves.toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/media/m1'), expect.objectContaining({ method: 'DELETE' }));
    });

    test('skips storage when there is no storage path', async () => {
      global.fetch.mockResolvedValue(ok({ success: true }));
      await mediaLibraryService.deleteMediaItem('m1', null);
      expect(deleteObject).not.toHaveBeenCalled();
    });
  });

  describe('checkDuplicates', () => {
    test('returns the server duplicates', async () => {
      global.fetch.mockResolvedValue(ok({ duplicates: ['a.mp4'] }));
      expect(await mediaLibraryService.checkDuplicates(['a.mp4', 'b.mp4'])).toEqual(['a.mp4']);
      expect(global.fetch.mock.calls[0][0]).toContain('filenames=a.mp4%2Cb.mp4');
    });

    test('never blocks an upload when the check fails or there is nothing to check', async () => {
      global.fetch.mockResolvedValue(fail());
      expect(await mediaLibraryService.checkDuplicates(['a.mp4'])).toEqual([]);
      expect(await mediaLibraryService.checkDuplicates([])).toEqual([]);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });
});
