import React from 'react';
import {
  Card,
  Skeleton,
  Stack,
  Group,
} from '@mantine/core';

/**
 * Skeleton loader for post cards
 * Used in Queue and Analytics pages while loading post data
 */
const PostCardSkeleton = (): JSX.Element => {
  return (
    <Card withBorder radius="md" padding="lg">
      <Stack gap="sm">
        {/* Header with date/time */}
        <Group justify="space-between">
          <Skeleton height={12} width={120} />
          <Skeleton height={20} width={60} radius="xl" />
        </Group>

        {/* Post content */}
        <Stack gap="xs">
          <Skeleton height={14} width="100%" />
          <Skeleton height={14} width="90%" />
          <Skeleton height={14} width="75%" />
        </Stack>

        {/* Metrics badges */}
        <Group gap="xs" mt="xs">
          <Skeleton height={22} width={60} radius="sm" />
          <Skeleton height={22} width={60} radius="sm" />
          <Skeleton height={22} width={60} radius="sm" />
        </Group>

        {/* Action buttons */}
        <Group justify="flex-end" gap="xs" mt="xs">
          <Skeleton height={28} width={28} radius="sm" />
          <Skeleton height={28} width={28} radius="sm" />
          <Skeleton height={28} width={28} radius="sm" />
        </Group>
      </Stack>
    </Card>
  );
};

export default PostCardSkeleton;
