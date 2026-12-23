const plugin = require('tailwindcss/plugin');
const { light, dark, toCssVars, toVarName } = require('./theme/palette');

// Semantic color -> CSS variable. Values live in theme/palette.js (light on :root, dark via media query).
const v = (key) => `rgb(var(${toVarName(key)}) / <alpha-value>)`;
const pair = (base, fg, text) => ({
  DEFAULT: v(base),
  ...(fg ? { foreground: v(fg) } : {}),
  ...(text ? { text: v(text) } : {}),
});

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        background: v('background'),
        foreground: v('foreground'),
        elevated: v('elevated'),
        muted: pair('muted', 'mutedForeground'),
        accent: pair('accent', 'accentForeground'),
        primary: pair('primary', 'primaryForeground'),
        secondary: pair('secondary', 'secondaryForeground'),
        card: pair('card', 'cardForeground'),
        grouped: pair('grouped', 'foreground'),
        destructive: pair('destructive', null, 'destructiveText'),
        success: pair('success', null, 'successText'),
        warning: pair('warning', null, 'warningText'),
        info: pair('info', null, 'infoText'),
        border: v('border'),
        input: v('input'),
        ring: v('ring'),
      },
      boxShadow: {
        'sm': '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
        'md': '0 2px 8px 0 rgba(0, 0, 0, 0.08)',
        'lg': '0 4px 16px 0 rgba(0, 0, 0, 0.1)',
        'xl': '0 8px 24px 0 rgba(0, 0, 0, 0.12)',
      },
      borderRadius: {
        'control': '12px', // buttons, inputs, chips
        'card': '20px', // cards and sheets
        'ios': '10px',
        'ios-lg': '13px',
        'ios-xl': '20px',
      },
      spacing: {
        'ios-xs': '4px',
        'ios-sm': '8px',
        'ios-md': '16px',
        'ios-lg': '24px',
        'ios-xl': '32px',
      },
    },
  },
  plugins: [
    // Emits light variables on :root and dark overrides under prefers-color-scheme.
    plugin(({ addBase }) => {
      addBase({
        ':root': toCssVars(light),
        '@media (prefers-color-scheme: dark)': { ':root': toCssVars(dark) },
      });
    }),
  ],
};
