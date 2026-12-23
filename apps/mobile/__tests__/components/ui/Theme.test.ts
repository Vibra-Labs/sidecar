import { lightColors, darkColors, getPlatformColor } from '../../../theme/colors';

const { toChannels, toVarName, toCssVars } = require('../../../theme/palette');

describe('palette', () => {
  it('defines the same keys for light and dark', () => {
    expect(Object.keys(darkColors).sort()).toEqual(Object.keys(lightColors).sort());
  });

  it('converts hex to rgb channels and camelCase to css vars', () => {
    expect(toChannels('#8B5CF6')).toBe('139 92 246');
    expect(toVarName('mutedForeground')).toBe('--muted-foreground');
    expect(toCssVars(lightColors)['--card']).toBe('255 255 255');
  });

  it('uses the dark surface tokens from the design spec', () => {
    expect(darkColors.background).toBe('#000000');
    expect(darkColors.card).toBe('#1C1C1E');
    expect(darkColors.elevated).toBe('#2C2C2E');
  });

  it('flips Threads to white in dark mode only', () => {
    expect(getPlatformColor('threads', 'light')).toBe('#000000');
    expect(getPlatformColor('threads', 'dark')).toBe('#FFFFFF');
    expect(getPlatformColor('instagram', 'dark')).toBe('#E1306C');
  });
});
