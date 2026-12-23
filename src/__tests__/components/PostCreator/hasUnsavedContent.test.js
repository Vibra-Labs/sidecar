import { hasUnsavedContent } from '../../../components/PostCreator/hasUnsavedContent';

describe('hasUnsavedContent (decides whether closing the composer asks to discard)', () => {
  it.each([
    ['empty post', { text: '', images: [], video: null }, false],
    ['whitespace-only text', { text: '   \n', images: [], video: null }, false],
    ['text', { text: 'hello', images: [], video: null }, true],
    ['an image', { text: '', images: [{}], video: null }, true],
    ['a video', { text: '', images: [], video: {} }, true],
  ])('%s → %s', (_, post, expected) => {
    expect(hasUnsavedContent(post)).toBe(expected);
  });
});
