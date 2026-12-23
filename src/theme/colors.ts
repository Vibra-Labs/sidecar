export type ColorShade = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
export type ColorScale = Record<ColorShade, string>;
export type ColorScheme = 'light' | 'dark';

export interface ThemeColors {
  background: { primary: string; secondary: string; tertiary: string; card: string; hover: string };
  text: { primary: string; secondary: string; tertiary: string; muted: string };
  border: { primary: string; secondary: string; muted: string };
  shadow: { sm: string; md: string; lg: string };
}

export interface ChartColors {
  primary: string;
  secondary: string;
  tertiary: string;
  quaternary: string;
  grid: Record<ColorScheme, string>;
  text: Record<ColorScheme, string>;
}

export interface ResolvedChartColors extends Omit<ChartColors, 'grid' | 'text'> {
  grid: string;
  text: string;
}

export const colors: Record<'primary' | 'brand' | 'gray' | 'success' | 'warning' | 'error' | 'info', ColorScale> = {
  // Primary brand colors: Sidecar orange. Index 6 is the light-mode accent, 4 the dark-mode accent.
  primary: {
    50: '#fff0e5',
    100: '#ffe4cc',
    200: '#fed7b5',
    300: '#fdba74',
    400: '#fb923c',
    500: '#f97316',
    600: '#c2410c',
    700: '#9a3412',
    800: '#7c2d12',
    900: '#5c210d'
  },

  // Kept as an alias of primary so older `brand` references stay on-palette
  brand: {
    50: '#fff0e5',
    100: '#ffe4cc',
    200: '#fed7b5',
    300: '#fdba74',
    400: '#fb923c',
    500: '#f97316',
    600: '#c2410c',
    700: '#9a3412',
    800: '#7c2d12',
    900: '#5c210d'
  },

  // Gray scale for light/dark modes
  gray: {
    50: '#f8f9fa',
    100: '#e9ecef',
    200: '#dee2e6',
    300: '#ced4da',
    400: '#adb5bd',
    500: '#6c757d',
    600: '#495057',
    700: '#343a40',
    800: '#212529',
    900: '#0d1117'
  },

  // Success colors
  success: {
    50: '#ecfdf5',
    100: '#d1fae5',
    200: '#a7f3d0',
    300: '#6ee7b7',
    400: '#34d399',
    500: '#10b981',
    600: '#059669',
    700: '#047857',
    800: '#065f46',
    900: '#064e3b'
  },

  // Warning colors
  warning: {
    50: '#fffbeb',
    100: '#fef3c7',
    200: '#fde68a',
    300: '#fcd34d',
    400: '#fbbf24',
    500: '#f59e0b',
    600: '#d97706',
    700: '#b45309',
    800: '#92400e',
    900: '#78350f'
  },

  // Error colors
  error: {
    50: '#fef2f2',
    100: '#fee2e2',
    200: '#fecaca',
    300: '#fca5a5',
    400: '#f87171',
    500: '#ef4444',
    600: '#dc2626',
    700: '#b91c1c',
    800: '#991b1b',
    900: '#7f1d1d'
  },

  // Info colors
  info: {
    50: '#eff6ff',
    100: '#dbeafe',
    200: '#bfdbfe',
    300: '#93c5fd',
    400: '#60a5fa',
    500: '#3b82f6',
    600: '#2563eb',
    700: '#1d4ed8',
    800: '#1e40af',
    900: '#1e3a8a'
  }
};

// Theme-specific color mappings (values match src/theme/sidecar.css)
export const lightTheme: ThemeColors = {
  background: {
    primary: '#f8f7f4',
    secondary: '#f2f0ec',
    tertiary: '#f2f0ec',
    card: '#ffffff',
    hover: '#f2f0ec'
  },
  text: {
    primary: '#1c1917',
    secondary: '#5c5650',
    tertiary: '#5c5650',
    muted: '#878079'
  },
  border: {
    primary: '#e8e4de',
    secondary: '#e8e4de',
    muted: '#f2f0ec'
  },
  shadow: {
    sm: '0 1px 2px #1c19170a, 0 2px 8px #1c19170d',
    md: '0 2px 4px #1c19170d, 0 8px 24px #1c191714',
    lg: '0 8px 16px #1c191714, 0 24px 48px #1c19171f'
  }
};

export const darkTheme: ThemeColors = {
  background: {
    primary: '#12100e',
    secondary: '#1a1715',
    tertiary: '#24201d',
    card: '#1a1715',
    hover: '#24201d'
  },
  text: {
    primary: '#f5f2ee',
    secondary: '#aca49b',
    tertiary: '#aca49b',
    muted: '#71695f'
  },
  border: {
    primary: '#2e2925',
    secondary: '#3a342f',
    muted: '#24201d'
  },
  shadow: {
    sm: '0 1px 2px #00000066',
    md: '0 4px 16px #0000008c',
    lg: '0 12px 40px #000000b3'
  }
};

// Chart colors that work well in both themes
export const chartColors: ChartColors = {
  primary: colors.primary[600],
  secondary: '#0a7aff',
  tertiary: '#10b981',
  quaternary: '#f59e0b',
  grid: {
    light: '#e8e4de',
    dark: '#2e2925'
  },
  text: {
    light: '#5c5650',
    dark: '#aca49b'
  }
};

// Utility function to get theme colors
export const getThemeColors = (colorScheme: string): ThemeColors => {
  return colorScheme === 'dark' ? darkTheme : lightTheme;
};

// Utility function to get chart colors for theme
export const getChartColors = (colorScheme: ColorScheme): ResolvedChartColors => ({
  ...chartColors,
  grid: chartColors.grid[colorScheme],
  text: chartColors.text[colorScheme]
});
