import React from 'react';
import { Card, Title, Text, Group, Stack, ThemeIcon, Button } from '@mantine/core';
import type { MantineSize, MantineSpacing, TitleOrder } from '@mantine/core';
import type { Icon as TablerIcon } from '@tabler/icons-react';

export type EmptyStateSize = 'sm' | 'md' | 'lg';

interface SizeConfig {
  padding: MantineSpacing;
  iconSize: number;
  titleOrder: TitleOrder;
  descriptionSize: MantineSize;
  buttonSize: MantineSize;
}

const SIZE_CONFIG: Record<EmptyStateSize, SizeConfig> = {
  sm: { padding: 'md', iconSize: 36, titleOrder: 5, descriptionSize: 'sm', buttonSize: 'xs' },
  md: { padding: 'lg', iconSize: 44, titleOrder: 4, descriptionSize: 'sm', buttonSize: 'sm' },
  lg: { padding: 'xl', iconSize: 52, titleOrder: 3, descriptionSize: 'sm', buttonSize: 'sm' },
};

export interface EmptyStateProps {
  /** Tabler icon component */
  icon?: TablerIcon;
  /** @deprecated Ignored; still passed by some callers. */
  emoji?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  actionLabel?: React.ReactNode;
  onAction?: () => void;
  secondaryActionLabel?: React.ReactNode;
  onSecondaryAction?: () => void;
  /** Accent color for the icon */
  color?: string;
  size?: EmptyStateSize;
}

/** Reusable empty state: what's missing, why it matters, and one next action. */
const EmptyState = ({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  color = 'violet',
  size = 'md',
}: EmptyStateProps): JSX.Element => {
  const config = SIZE_CONFIG[size] || SIZE_CONFIG.md;
  const hasPrimary = Boolean(actionLabel && onAction);
  const hasSecondary = Boolean(secondaryActionLabel && onSecondaryAction);

  return (
    <Card withBorder radius="md" padding={config.padding}>
      <Stack align="center" gap="sm" ta="center" maw={480} mx="auto">
        {Icon && (
          <ThemeIcon size={config.iconSize} radius="xl" variant="light" color={color}>
            <Icon size={Math.round(config.iconSize * 0.5)} />
          </ThemeIcon>
        )}

        <Title order={config.titleOrder}>{title}</Title>

        {description && (
          <Text size={config.descriptionSize} c="dimmed">
            {description}
          </Text>
        )}

        {(hasPrimary || hasSecondary) && (
          <Group gap="sm" justify="center" mt="xs">
            {hasPrimary && (
              <Button size={config.buttonSize} onClick={onAction}>
                {actionLabel}
              </Button>
            )}
            {hasSecondary && (
              <Button size={config.buttonSize} variant="default" onClick={onSecondaryAction}>
                {secondaryActionLabel}
              </Button>
            )}
          </Group>
        )}
      </Stack>
    </Card>
  );
};

export default EmptyState;
