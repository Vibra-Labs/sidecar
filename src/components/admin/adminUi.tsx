import React from 'react';
import { Text, useComputedColorScheme, MantineSpacing } from '@mantine/core';
import { getChartColors } from '../../theme/colors';

// Accent orange first, then hues that also differ in lightness. Dark values match the dark tokens.
const SERIES_COLORS: Record<'light' | 'dark', string[]> = {
  light: ['#c2410c', '#0a7aff', '#137a3a', '#7d6200', '#be123c', '#5c5650'],
  dark: ['#fb923c', '#6ab8ff', '#4ade80', '#facc15', '#fb7185', '#aca49b'],
};

export interface AdminChartColors {
  series: string[];
  grid: string;
  text: string;
}

export function useAdminChartColors(): AdminChartColors {
  const colorScheme = useComputedColorScheme('light');
  const { grid, text } = getChartColors(colorScheme);
  return { series: SERIES_COLORS[colorScheme], grid, text };
}

export const chartTooltipStyle: {
  contentStyle: React.CSSProperties;
  labelStyle: React.CSSProperties;
  itemStyle: React.CSSProperties;
} = {
  contentStyle: {
    background: 'var(--surface-raised)',
    border: '1px solid var(--line)',
    borderRadius: 'var(--radius-sm)',
    boxShadow: 'var(--shadow-sm)',
    fontSize: 12,
    color: 'var(--ink)',
  },
  labelStyle: { color: 'var(--ink)', fontWeight: 600 },
  itemStyle: { color: 'var(--ink)' },
};

export interface CardTitleProps {
  children?: React.ReactNode;
  mb?: MantineSpacing;
}

export function CardTitle({ children, mb = 'md' }: CardTitleProps): JSX.Element {
  return (
    <Text component="h2" m={0} mb={mb} fz={16} lh="24px" fw={600}>
      {children}
    </Text>
  );
}

export interface StatTileProps {
  label?: React.ReactNode;
  value?: React.ReactNode;
  children?: React.ReactNode;
}

export function StatTile({ label, value, children }: StatTileProps): JSX.Element {
  return (
    <div className="sc-stat">
      <div className="sc-stat-label">{label}</div>
      <div className="sc-stat-value">{value}</div>
      {children}
    </div>
  );
}
