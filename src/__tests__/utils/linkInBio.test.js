import {
  DEFAULT_LINK_THEME,
  resolveLinkTheme,
  isGradientBackground,
  getButtonRadius,
  getClickRate,
  getLinkLimit,
  getPageLimit,
  normalizeLinkUrl,
  getFontStylesheetUrl,
  getFontStack,
  getThemePresets,
  isThemeLocked,
  FREE_THEME_COUNT,
} from '../../utils/linkInBio';
import { FREE_LIMITS, PRO_LIMITS } from '../../config/pricing';

describe('linkInBio helpers', () => {
  it('resolveLinkTheme falls back to the default theme when none is saved', () => {
    expect(resolveLinkTheme(undefined)).toEqual(DEFAULT_LINK_THEME);
    expect(resolveLinkTheme(null)).toEqual(DEFAULT_LINK_THEME);
  });

  it('default theme is the Sidecar look', () => {
    expect(DEFAULT_LINK_THEME).toEqual({
      backgroundColor: '#f8f7f4',
      textColor: '#1c1917',
      mutedTextColor: '#5c5650',
      buttonColor: '#ffffff',
      buttonTextColor: '#1c1917',
      buttonBorderColor: '#e8e4de',
      accentColor: '#f97316',
      buttonStyle: 'rounded',
      fontFamily: 'system',
    });
  });

  it('resolveLinkTheme leaves a saved Classic theme unchanged (no Sidecar extras added)', () => {
    const classic = {
      backgroundColor: '#ffffff',
      textColor: '#000000',
      buttonColor: '#7c3aed',
      buttonTextColor: '#ffffff',
      buttonStyle: 'rounded',
      fontFamily: 'Inter',
    };
    expect(resolveLinkTheme(classic)).toEqual(classic);
  });

  it('theme presets start with a free Sidecar preset and keep Classic', () => {
    const presets = getThemePresets();
    expect(presets[0]).toEqual({ id: 'sidecar', name: 'Sidecar', theme: DEFAULT_LINK_THEME });
    expect(presets.map((p) => p.id)).toContain('default');
    expect(isThemeLocked(0, false)).toBe(false);
  });

  it('free plan keeps Sidecar plus the original free themes', () => {
    const freeIds = getThemePresets()
      .filter((_, index) => !isThemeLocked(index, false))
      .map((p) => p.id);
    expect(freeIds).toEqual(['sidecar', 'default', 'dark', 'minimal', 'gradient-purple']);
    expect(FREE_THEME_COUNT).toBe(5);
    expect(isThemeLocked(5, false)).toBe(true);
    expect(isThemeLocked(5, true)).toBe(false);
  });

  it('resolveLinkTheme keeps the user colors and fills missing fields', () => {
    const theme = resolveLinkTheme({ backgroundColor: '#000000', buttonColor: '#00ff88' });
    expect(theme.backgroundColor).toBe('#000000');
    expect(theme.buttonColor).toBe('#00ff88');
    expect(theme.textColor).toBe(DEFAULT_LINK_THEME.textColor);
    expect(theme.buttonStyle).toBe(DEFAULT_LINK_THEME.buttonStyle);
  });

  it('isGradientBackground detects CSS gradients', () => {
    expect(isGradientBackground('linear-gradient(135deg, #fff 0%, #000 100%)')).toBe(true);
    expect(isGradientBackground('#ffffff')).toBe(false);
    expect(isGradientBackground(undefined)).toBe(false);
  });

  it('getButtonRadius maps button styles', () => {
    expect(getButtonRadius('pill')).toBe(999);
    expect(getButtonRadius('square')).toBe(4);
    expect(getButtonRadius('rounded')).toBe(12);
    expect(getButtonRadius(undefined)).toBe(12);
  });

  it('getClickRate returns a percentage string with one decimal', () => {
    expect(getClickRate({ totalViews: 200, totalClicks: 25 })).toBe('12.5%');
    expect(getClickRate({ totalViews: 0, totalClicks: 3 })).toBe('0%');
    expect(getClickRate(undefined)).toBe('0%');
  });

  it('plan limits come from pricing config', () => {
    expect(getLinkLimit(false)).toBe(FREE_LIMITS.linksPerPage);
    expect(getLinkLimit(true)).toBe(PRO_LIMITS.linksPerPage);
    expect(getPageLimit(false)).toBe(FREE_LIMITS.linkInBioPages);
    expect(getPageLimit(true)).toBe(PRO_LIMITS.linkInBioPages);
  });

  it('normalizeLinkUrl adds https:// when no protocol is given', () => {
    expect(normalizeLinkUrl('example.com')).toBe('https://example.com');
    expect(normalizeLinkUrl('  http://a.co ')).toBe('http://a.co');
    expect(normalizeLinkUrl('https://a.co')).toBe('https://a.co');
    expect(normalizeLinkUrl('')).toBe('');
  });

  it('getFontStylesheetUrl loads only the selected Google font', () => {
    expect(getFontStylesheetUrl('Space Mono')).toBe(
      'https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&display=swap'
    );
    expect(getFontStylesheetUrl('Inter')).toContain('family=Inter:wght@400;500;600;700');
    expect(getFontStylesheetUrl('Comic Sans')).toBeNull();
    expect(getFontStylesheetUrl(undefined)).toBeNull();
  });

  it('getFontStack prefers the chosen font and falls back to the system stack', () => {
    expect(getFontStack('Poppins')).toBe('"Poppins", var(--font-sans), sans-serif');
    expect(getFontStack(undefined)).toBe('var(--font-sans), sans-serif');
    expect(getFontStack('Bad"Font')).toBe('var(--font-sans), sans-serif');
  });
});
