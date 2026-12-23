/**
 * Single source of truth for Sidecar colors (plain CJS so tailwind.config.js can require it).
 * - tailwind.config.js turns these into CSS variables (light on :root, dark under prefers-color-scheme)
 * - theme/colors.ts re-exports them typed for raw-hex use (icons, gradients, charts) via useThemeColors()
 */

const light = {
  background: '#FFFFFF',
  foreground: '#000000',
  card: '#FFFFFF',
  cardForeground: '#000000',
  elevated: '#FFFFFF',
  muted: '#F2F2F7',
  mutedForeground: '#8E8E93',
  secondary: '#F2F2F7',
  secondaryForeground: '#000000',
  grouped: '#F2F2F7',
  border: '#E5E5EA',
  input: '#E5E5EA',
  primary: '#8B5CF6',
  primaryForeground: '#FFFFFF',
  accent: '#8B5CF6',
  accentForeground: '#FFFFFF',
  destructive: '#FF3B30',
  destructiveText: '#D70015',
  success: '#34C759',
  successText: '#248A3D',
  warning: '#FF9500',
  warningText: '#CC7A00',
  info: '#007AFF',
  infoText: '#0062CC',
  ring: '#8B5CF6',
  placeholder: '#A1A1AA',
  grabber: '#A1A1AA',
};

const dark = {
  ...light,
  background: '#000000',
  foreground: '#FFFFFF',
  card: '#1C1C1E',
  cardForeground: '#FFFFFF',
  elevated: '#2C2C2E',
  muted: '#2C2C2E',
  mutedForeground: '#98989F',
  secondary: '#2C2C2E',
  secondaryForeground: '#FFFFFF',
  grouped: '#000000',
  // white at 8% over the dark surfaces, flattened so it works with alpha modifiers
  border: '#2E2E30',
  input: '#3A3A3C',
  primary: '#8B5CF6',
  destructive: '#FF453A',
  destructiveText: '#FF6961',
  success: '#30D158',
  successText: '#30D158',
  warning: '#FF9F0A',
  warningText: '#FF9F0A',
  info: '#0A84FF',
  infoText: '#64A8FF',
  placeholder: '#6E6E73',
  grabber: '#48484A',
};

const brand = {
  primary: '#8B5CF6',
  violet: '#8B5CF6',
  pink: '#EC4899',
  gradient: ['#8B5CF6', '#EC4899'],
};

// Brand-accurate platform colors. `threads` is black in light mode and white in dark mode.
const platforms = {
  threads: { light: '#000000', dark: '#FFFFFF' },
  instagram: { light: '#E1306C', dark: '#E1306C' },
  facebook: { light: '#1877F2', dark: '#1877F2' },
  bluesky: { light: '#0085FF', dark: '#0085FF' },
  mastodon: { light: '#6364FF', dark: '#6364FF' },
};

/** '#RRGGBB' -> '139 92 246' (space separated channels for `rgb(var(--x) / <alpha-value>)`) */
function toChannels(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** 'cardForeground' -> '--card-foreground' */
function toVarName(key) {
  return '--' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
}

function toCssVars(scheme) {
  const out = {};
  Object.keys(scheme).forEach((key) => {
    out[toVarName(key)] = toChannels(scheme[key]);
  });
  return out;
}

module.exports = { light, dark, brand, platforms, toChannels, toVarName, toCssVars };
