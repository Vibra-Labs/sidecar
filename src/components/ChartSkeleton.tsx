import React from 'react';
import { Card, Skeleton, Stack, Group } from '@mantine/core';

export interface ChartSkeletonProps {
  /** Chart area height (default: '300px') */
  height?: string | number;
  /** Whether to show a legend placeholder (default: true) */
  showLegend?: boolean;
}

/** Skeleton loader for chart cards. */
const ChartSkeleton = ({ height = '300px', showLegend = true }: ChartSkeletonProps): JSX.Element => (
  <Card withBorder radius="md" p="md">
    <Stack gap="md">
      <Group justify="space-between">
        <Skeleton height={20} width={160} />
        <Skeleton height={28} width={120} radius="sm" />
      </Group>
      {showLegend && (
        <Group gap="md">
          <Skeleton height={12} width={70} />
          <Skeleton height={12} width={70} />
          <Skeleton height={12} width={70} />
        </Group>
      )}
      <Skeleton height={height} radius="sm" />
    </Stack>
  </Card>
);

export default ChartSkeleton;
