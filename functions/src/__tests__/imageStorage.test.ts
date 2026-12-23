import {
  downloadAndSaveImage,
  saveThreadsProfilePicture,
  deleteThreadsProfilePicture,
  deleteBrandSetLogo,
} from '../utils/imageStorage';
import * as admin from 'firebase-admin';

jest.mock('firebase-admin', () => ({
  storage: jest.fn(),
}));

global.fetch = jest.fn();

interface MockFile {
  save: jest.Mock;
  delete: jest.Mock;
}

describe('Image Storage Utils', () => {
  let mockFile: MockFile;
  let bucketFile: jest.Mock;

  const mockImageResponse = (contentType: string | null): void => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      arrayBuffer: jest.fn().mockResolvedValue(Buffer.from('fake-image-data')),
      headers: { get: jest.fn().mockReturnValue(contentType) },
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockFile = {
      save: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    bucketFile = jest.fn().mockReturnValue(mockFile);
    (admin.storage as jest.Mock).mockReturnValue({
      bucket: jest.fn().mockReturnValue({ name: 'test-bucket.appspot.com', file: bucketFile }),
    });
  });

  describe('downloadAndSaveImage', () => {
    it('saves under the user avatar path and returns a URL whose token matches the stored download token', async () => {
      mockImageResponse('image/jpeg');

      const result = await downloadAndSaveImage('https://example.com/a.jpg', 'user-1', 'test.jpg');

      expect(result.success).toBe(true);
      expect(bucketFile).toHaveBeenCalledWith('users/user-1/avatars/test.jpg');

      const saveOptions = mockFile.save.mock.calls[0][1];
      const storedToken: string = saveOptions.metadata.firebaseStorageDownloadTokens;
      expect(saveOptions.contentType).toBe('image/jpeg');
      expect(result.url).toBe(
        `https://firebasestorage.googleapis.com/v0/b/test-bucket.appspot.com/o/${encodeURIComponent('users/user-1/avatars/test.jpg')}?alt=media&token=${storedToken}`
      );
    });

    it.each([
      ['image/png', 'png'],
      ['image/gif', 'gif'],
      ['image/webp', 'webp'],
      [null, 'jpg'],
    ])('derives the generated filename extension from content-type %s', async (contentType: string | null, ext: string) => {
      mockImageResponse(contentType);

      await downloadAndSaveImage('https://example.com/img', 'user-1');

      expect(bucketFile.mock.calls[0][0]).toMatch(new RegExp(`^users/user-1/avatars/[0-9a-f-]+\\.${ext}$`));
    });

    it('fails without fetching when no URL is given', async () => {
      const result = await downloadAndSaveImage('  ', 'user-1');

      expect(result.success).toBe(false);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('fails without uploading when the download is not OK', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 404 });

      const result = await downloadAndSaveImage('https://example.com/a.jpg', 'user-1');

      expect(result.success).toBe(false);
      expect(result.error).toContain('404');
      expect(mockFile.save).not.toHaveBeenCalled();
    });

    it('returns a failure result (does not throw) when the upload fails', async () => {
      mockImageResponse('image/jpeg');
      mockFile.save.mockRejectedValue(new Error('storage down'));

      const result = await downloadAndSaveImage('https://example.com/a.jpg', 'user-1');

      expect(result).toEqual({ success: false, error: 'storage down' });
    });
  });

  describe('saveThreadsProfilePicture', () => {
    it('stores the avatar under a deterministic per-account filename', async () => {
      mockImageResponse('image/jpeg');

      const result = await saveThreadsProfilePicture('https://scontent.example.com/p.jpg', 'user123', 'threads456');

      expect(bucketFile).toHaveBeenCalledWith('users/user123/avatars/threads_threads456_avatar.jpg');
      expect(result).toContain('firebasestorage.googleapis.com');
    });

    it('falls back to the original URL when saving fails', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 500 });

      const result = await saveThreadsProfilePicture('https://scontent.example.com/p.jpg', 'user123', 'threads456');

      expect(result).toBe('https://scontent.example.com/p.jpg');
    });

    it('returns undefined when there is no URL', async () => {
      expect(await saveThreadsProfilePicture(undefined, 'user123', 'threads456')).toBeUndefined();
    });
  });

  describe('deletion', () => {
    it('deleteThreadsProfilePicture deletes the same path it saved to and swallows missing-file errors', async () => {
      mockFile.delete.mockRejectedValue(new Error('No such object'));

      await expect(deleteThreadsProfilePicture('user123', 'threads456')).resolves.toBeUndefined();
      expect(bucketFile).toHaveBeenCalledWith('users/user123/avatars/threads_threads456_avatar.jpg');
    });

    it('deleteBrandSetLogo decodes the storage path from a Firebase download URL', async () => {
      const path = 'users/u1/brandSets/logo 1.png';
      const url = `https://firebasestorage.googleapis.com/v0/b/b/o/${encodeURIComponent(path)}?alt=media&token=t`;

      await deleteBrandSetLogo(url);

      expect(bucketFile).toHaveBeenCalledWith(path);
      expect(mockFile.delete).toHaveBeenCalled();
    });

    it('deleteBrandSetLogo deletes nothing for an unparseable URL', async () => {
      await deleteBrandSetLogo('https://example.com/logo.png');

      expect(mockFile.delete).not.toHaveBeenCalled();
    });
  });
});
