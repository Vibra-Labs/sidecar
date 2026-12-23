import i18n from 'i18next';
import { getAppLocale } from '../../utils/locale';

describe('getAppLocale', () => {
  const originalLanguage = i18n.language;

  const setLanguage = (language) => {
    Object.defineProperty(i18n, 'language', { value: language, configurable: true, writable: true });
  };

  afterEach(() => {
    setLanguage(originalLanguage);
  });

  it('returns es when the app language is Spanish', () => {
    setLanguage('es');
    expect(getAppLocale()).toBe('es');
  });

  it('returns en when the app language is English', () => {
    setLanguage('en');
    expect(getAppLocale()).toBe('en');
  });

  it('maps regional variants to the base app locale', () => {
    setLanguage('es-MX');
    expect(getAppLocale()).toBe('es');
    setLanguage('en-US');
    expect(getAppLocale()).toBe('en');
  });

  it('returns undefined for unsupported languages so the browser default applies', () => {
    setLanguage('fr');
    expect(getAppLocale()).toBeUndefined();
  });

  it('returns undefined when no language is set', () => {
    setLanguage(undefined);
    expect(getAppLocale()).toBeUndefined();
  });

  it('formats dates in Spanish when the app language is Spanish', () => {
    setLanguage('es');
    const label = new Date(2026, 0, 15).toLocaleDateString(getAppLocale(), { month: 'long' });
    expect(label).toBe('enero');
  });
});
