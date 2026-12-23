// The i18next default instance is the one configured in src/i18n.ts.
import i18n from 'i18next';

const SUPPORTED_LOCALES: readonly string[] = ['en', 'es'];

// BCP-47 locale for date/time formatting that follows the app language,
// or undefined (browser default) when the language is unknown.
export function getAppLocale(): string | undefined {
  const base: string | undefined = i18n.language?.split('-')[0]?.toLowerCase();
  return base && SUPPORTED_LOCALES.includes(base) ? base : undefined;
}
