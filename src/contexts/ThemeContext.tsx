import React, { createContext, useContext, useState, useEffect } from 'react';

export type ColorScheme = 'light' | 'dark';
export type ThemePreference = ColorScheme | 'auto';

export interface ThemeContextValue {
  colorScheme: ColorScheme;
  themePreference: ThemePreference;
  toggleColorScheme: () => void;
  setThemeMode: (mode: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

// The saved value is trusted as-is, as before; only the type is narrowed here.
const readStoredPreference = (): ThemePreference => (
  (localStorage.getItem('mantine-color-scheme') as ThemePreference | null) || 'auto'
);

export const useTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

export const ThemeProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  // Theme preference: 'light', 'dark', or 'auto'
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    return readStoredPreference();
  });

  // Actual color scheme being displayed
  const [colorScheme, setColorScheme] = useState<ColorScheme>(() => {
    const preference = readStoredPreference();
    if (preference === 'auto') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return preference;
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const handleSystemThemeChange = (e: MediaQueryListEvent): void => {
      // Only update if preference is 'auto'
      if (themePreference === 'auto') {
        setColorScheme(e.matches ? 'dark' : 'light');
      }
    };

    // Listen for system theme changes
    mediaQuery.addEventListener('change', handleSystemThemeChange);

    // Update color scheme based on current preference
    if (themePreference === 'auto') {
      setColorScheme(mediaQuery.matches ? 'dark' : 'light');
    } else {
      setColorScheme(themePreference);
    }

    return () => mediaQuery.removeEventListener('change', handleSystemThemeChange);
  }, [themePreference]);

  const toggleColorScheme = (): void => {
    const newScheme: ColorScheme = colorScheme === 'dark' ? 'light' : 'dark';
    setThemePreference(newScheme);
    setColorScheme(newScheme);
    localStorage.setItem('mantine-color-scheme', newScheme);
  };

  const setThemeMode = (mode: ThemePreference): void => {
    setThemePreference(mode);
    localStorage.setItem('mantine-color-scheme', mode);

    if (mode === 'auto') {
      const systemPreference: ColorScheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      setColorScheme(systemPreference);
    } else {
      setColorScheme(mode);
    }
  };

  return (
    <ThemeContext.Provider value={{
      colorScheme,
      themePreference,
      toggleColorScheme,
      setThemeMode
    }}>
      {children}
    </ThemeContext.Provider>
  );
};
