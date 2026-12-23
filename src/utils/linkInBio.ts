// Pure helpers shared by the Link in bio editor and the public page.
import { FREE_LIMITS, PRO_LIMITS } from '../config/pricing';

export type ButtonStyle = 'rounded' | 'square' | 'pill';

/** Colors and fonts of a Link in bio page. Optional keys are Sidecar-only additions. */
export interface LinkTheme {
  backgroundColor: string;
  textColor: string;
  mutedTextColor?: string;
  buttonColor: string;
  buttonTextColor: string;
  buttonBorderColor?: string;
  accentColor?: string;
  buttonStyle: ButtonStyle | string;
  fontFamily: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  theme: LinkTheme;
}

export interface LinkAnalyticsSummary {
  totalViews?: number;
  totalClicks?: number;
}

// "Sidecar" preset: saved on new pages and used when a page has no saved theme.
// Keep in sync with DEFAULT_LINK_IN_BIO_THEME in functions/src/routes/linkInBio.ts.
export const DEFAULT_LINK_THEME: Required<LinkTheme> = {
  backgroundColor: '#f8f7f4',
  textColor: '#1c1917',
  mutedTextColor: '#5c5650',
  buttonColor: '#ffffff',
  buttonTextColor: '#1c1917',
  buttonBorderColor: '#e8e4de',
  accentColor: '#f97316',
  buttonStyle: 'rounded',
  fontFamily: 'system',
};

// Optional Sidecar-only colors. They are not merged into saved themes so older looks stay as they were.
const { mutedTextColor, buttonBorderColor, accentColor, ...BASE_LINK_THEME }: LinkTheme = DEFAULT_LINK_THEME;

// The first FREE_THEME_COUNT presets are on the Free plan, the rest need Pro.
export const FREE_THEME_COUNT: number = 5;

export function isThemeLocked(index: number, isPremium: boolean): boolean {
  return !isPremium && index >= FREE_THEME_COUNT;
}

export function getThemePresets(): ThemePreset[] {
  return [
    // ===== FREE THEMES (first FREE_THEME_COUNT) =====
    { id: 'sidecar', name: 'Sidecar', theme: { ...DEFAULT_LINK_THEME } },
    {
      id: 'default',
      name: 'Classic',
      theme: {
        backgroundColor: '#ffffff',
        textColor: '#000000',
        buttonColor: '#7c3aed',
        buttonTextColor: '#ffffff',
        buttonStyle: 'rounded',
        fontFamily: 'Inter',
      },
    },
    {
      id: 'dark',
      name: 'Dark',
      theme: {
        backgroundColor: '#1a1a2e',
        textColor: '#ffffff',
        buttonColor: '#7c3aed',
        buttonTextColor: '#ffffff',
        buttonStyle: 'rounded',
        fontFamily: 'Inter',
      },
    },
    {
      id: 'minimal',
      name: 'Minimal',
      theme: {
        backgroundColor: '#f8f9fa',
        textColor: '#333333',
        buttonColor: '#333333',
        buttonTextColor: '#ffffff',
        buttonStyle: 'square',
        fontFamily: 'Inter',
      },
    },
    {
      id: 'gradient-purple',
      name: 'Violet',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        textColor: '#ffffff',
        buttonColor: '#ffffff',
        buttonTextColor: '#764ba2',
        buttonStyle: 'pill',
        fontFamily: 'Poppins',
      },
    },
    // ===== PREMIUM THEMES (rest) =====
    {
      id: 'gradient-sunset',
      name: 'Sunset',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
        textColor: '#ffffff',
        buttonColor: '#ffffff',
        buttonTextColor: '#f5576c',
        buttonStyle: 'pill',
        fontFamily: 'Poppins',
      },
    },
    {
      id: 'ocean',
      name: 'Ocean',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #0f2027 0%, #203a43 50%, #2c5364 100%)',
        textColor: '#ffffff',
        buttonColor: '#00d9ff',
        buttonTextColor: '#0f2027',
        buttonStyle: 'rounded',
        fontFamily: 'Inter',
      },
    },
    {
      id: 'nature',
      name: 'Nature',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #134e5e 0%, #71b280 100%)',
        textColor: '#ffffff',
        buttonColor: '#ffffff',
        buttonTextColor: '#134e5e',
        buttonStyle: 'pill',
        fontFamily: 'Inter',
      },
    },
    {
      id: 'neon',
      name: 'Neon',
      theme: {
        backgroundColor: '#0a0a0a',
        textColor: '#00ff88',
        buttonColor: '#00ff88',
        buttonTextColor: '#0a0a0a',
        buttonStyle: 'square',
        fontFamily: 'Space Mono',
      },
    },
    {
      id: 'gradient-peach',
      name: 'Peach',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)',
        textColor: '#5d4037',
        buttonColor: '#ff7043',
        buttonTextColor: '#ffffff',
        buttonStyle: 'pill',
        fontFamily: 'Poppins',
      },
    },
    {
      id: 'gradient-aurora',
      name: 'Aurora',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #00c6fb 0%, #005bea 50%, #7c3aed 100%)',
        textColor: '#ffffff',
        buttonColor: '#ffffff',
        buttonTextColor: '#005bea',
        buttonStyle: 'pill',
        fontFamily: 'Poppins',
      },
    },
    {
      id: 'gradient-midnight',
      name: 'Midnight',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #232526 0%, #414345 100%)',
        textColor: '#ffffff',
        buttonColor: '#ffd700',
        buttonTextColor: '#232526',
        buttonStyle: 'rounded',
        fontFamily: 'Inter',
      },
    },
    {
      id: 'gradient-candy',
      name: 'Candy',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #ff9a9e 0%, #fecfef 50%, #fecfef 100%)',
        textColor: '#6b2d5b',
        buttonColor: '#ff6b95',
        buttonTextColor: '#ffffff',
        buttonStyle: 'pill',
        fontFamily: 'Poppins',
      },
    },
    {
      id: 'gradient-forest',
      name: 'Forest',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #0b3d0b 0%, #1e5631 50%, #3d8b40 100%)',
        textColor: '#ffffff',
        buttonColor: '#90EE90',
        buttonTextColor: '#0b3d0b',
        buttonStyle: 'rounded',
        fontFamily: 'Inter',
      },
    },
    {
      id: 'gradient-galaxy',
      name: 'Galaxy',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #0f0c29 0%, #302b63 50%, #24243e 100%)',
        textColor: '#ffffff',
        buttonColor: '#e040fb',
        buttonTextColor: '#ffffff',
        buttonStyle: 'pill',
        fontFamily: 'Poppins',
      },
    },
    {
      id: 'gradient-fire',
      name: 'Fire',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #f12711 0%, #f5af19 100%)',
        textColor: '#ffffff',
        buttonColor: '#ffffff',
        buttonTextColor: '#f12711',
        buttonStyle: 'pill',
        fontFamily: 'Poppins',
      },
    },
    {
      id: 'gradient-lavender',
      name: 'Lavender',
      theme: {
        backgroundColor: 'linear-gradient(135deg, #e6e6fa 0%, #d8bfd8 50%, #dda0dd 100%)',
        textColor: '#4a235a',
        buttonColor: '#9b59b6',
        buttonTextColor: '#ffffff',
        buttonStyle: 'rounded',
        fontFamily: 'Poppins',
      },
    },
  ];
}

// Google fonts used by the theme presets, with the weights each one needs.
const GOOGLE_FONTS: Record<string, string> = {
  Inter: '400;500;600;700',
  Poppins: '400;500;600;700',
  'Space Mono': '400;700',
};

export function resolveLinkTheme(theme: Partial<LinkTheme> | null | undefined): LinkTheme {
  if (!theme) return { ...DEFAULT_LINK_THEME };
  return { ...BASE_LINK_THEME, ...theme };
}

export function isGradientBackground(background: unknown): boolean {
  return typeof background === 'string' && background.includes('gradient');
}

export function getButtonRadius(buttonStyle: string | null | undefined): number {
  if (buttonStyle === 'pill') return 999;
  if (buttonStyle === 'square') return 4;
  return 12;
}

export function getClickRate(summary: LinkAnalyticsSummary | null | undefined): string {
  const views = summary?.totalViews || 0;
  const clicks = summary?.totalClicks || 0;
  if (!views || !clicks) return '0%';
  return `${((clicks / views) * 100).toFixed(1)}%`;
}

export function getLinkLimit(isPremium: boolean): number {
  return isPremium ? PRO_LIMITS.linksPerPage : FREE_LIMITS.linksPerPage;
}

export function getPageLimit(isPremium: boolean): number {
  return isPremium ? PRO_LIMITS.linkInBioPages : FREE_LIMITS.linkInBioPages;
}

export function normalizeLinkUrl(url: string | null | undefined): string {
  const trimmed = (url || '').trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function getFontStylesheetUrl(fontFamily: string): string | null {
  const weights = GOOGLE_FONTS[fontFamily];
  if (!weights) return null;
  const family = fontFamily.replace(/ /g, '+');
  return `https://fonts.googleapis.com/css2?family=${family}:wght@${weights}&display=swap`;
}

export function getFontStack(fontFamily: string): string {
  if (GOOGLE_FONTS[fontFamily]) return `"${fontFamily}", var(--font-sans), sans-serif`;
  return 'var(--font-sans), sans-serif';
}
