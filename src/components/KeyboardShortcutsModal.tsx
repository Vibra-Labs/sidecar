import React from 'react';
import { Modal, Text, Group, Stack, Box, Kbd, Divider } from '@mantine/core';

/**
 * Modal displaying all available keyboard shortcuts
 * Organized by category for easy reference
 */
interface Shortcut {
  keys: string[];
  description: string;
}

interface ShortcutSection {
  category: string;
  items: Shortcut[];
}

export interface KeyboardShortcutsModalProps {
  opened: boolean;
  onClose: () => void;
  isMac?: boolean;
}

const KeyboardShortcutsModal = ({ opened, onClose, isMac = false }: KeyboardShortcutsModalProps): JSX.Element => {
  const modKey = isMac ? '⌘' : 'Ctrl';

  const shortcuts: ShortcutSection[] = [
    {
      category: 'Navigation',
      items: [
        { keys: ['G', 'D'], description: 'Go to Dashboard' },
        { keys: ['G', 'Q'], description: 'Go to Posts' },
        { keys: ['G', 'A'], description: 'Go to Analytics' },
        { keys: ['G', 'S'], description: 'Go to Settings' },
      ],
    },
    {
      category: 'Actions',
      items: [
        { keys: ['C'], description: 'Create new post' },
        { keys: ['Esc'], description: 'Close modal/cancel' },
      ],
    },
    {
      category: 'Global',
      items: [
        { keys: [modKey, 'K'], description: 'Open command palette' },
        { keys: ['?'], description: 'Show keyboard shortcuts' },
      ],
    },
  ];

  const ShortcutItem = ({ keys, description }: Shortcut): JSX.Element => (
    <Group justify="space-between" py="xs">
      <Text size="sm">
        {description}
      </Text>
      <Group gap={4}>
        {keys.map((key, index) => (
          <React.Fragment key={index}>
            <Kbd size="sm">
              {key}
            </Kbd>
            {index < keys.length - 1 && (
              <Text size="xs" c="dimmed">
                {keys[0] === modKey ? '+' : 'then'}
              </Text>
            )}
          </React.Fragment>
        ))}
      </Group>
    </Group>
  );

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={<Text fw={600}>Keyboard shortcuts</Text>}
      size="lg"
      centered
    >
      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          Press <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd> + <Kbd>K</Kbd> to quickly access any
          action or page.
        </Text>

        {shortcuts.map((section, index) => (
          <Box key={section.category}>
            <Text size="sm" fw={600} mb="xs">
              {section.category}
            </Text>
            <Stack gap={0}>
              {section.items.map((item, itemIndex) => (
                <ShortcutItem key={itemIndex} {...item} />
              ))}
            </Stack>
            {index < shortcuts.length - 1 && <Divider mt="sm" />}
          </Box>
        ))}

        <Text size="xs" c="dimmed">
          Shortcuts are paused while you type in a text field.
        </Text>
      </Stack>
    </Modal>
  );
};

export default KeyboardShortcutsModal;
