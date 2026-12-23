import React, { useState, useEffect, useMemo } from 'react';
import { Modal, TextInput, Stack, Group, Text, ActionIcon, ScrollArea, UnstyledButton, Kbd } from '@mantine/core';
import {
  IconHome,
  IconStack2,
  IconChartLine,
  IconSettings,
  IconPlus,
  IconCreditCard,
  IconSearch,
  IconX,
  IconFileImport,
  IconSparkles,
} from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';
import { getThemeColors } from '../theme/colors';

interface Command {
  id: string;
  label: string;
  description: string;
  icon: TablerIcon;
  action: () => void;
  keywords: string[];
}

interface CommandItemProps {
  command: Command;
  isSelected: boolean;
  onClick: () => void;
}

export interface CommandPaletteProps {
  opened: boolean;
  onClose: () => void;
  /** Accepted for parity with KeyboardShortcutsModal; not used. */
  isMac?: boolean;
}

/**
 * Command Palette component for quick navigation and actions
 * Triggered by Cmd/Ctrl + K
 */
const CommandPalette = ({ opened, onClose }: CommandPaletteProps): JSX.Element => {
  const navigate = useNavigate();
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);
  const [search, setSearch] = useState<string>('');
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  // Available commands
  const commands = useMemo<Command[]>(() => [
    {
      id: 'dashboard',
      label: 'Dashboard',
      description: 'Overview of your accounts and upcoming posts',
      icon: IconHome,
      action: () => navigate('/app/dashboard'),
      keywords: ['home', 'overview', 'main'],
    },
    {
      id: 'queue',
      label: 'Posts',
      description: 'Your queue, drafts, and published posts',
      icon: IconStack2,
      action: () => navigate('/app/queue'),
      keywords: ['scheduled', 'calendar', 'posts'],
    },
    {
      id: 'create-post',
      label: 'Create Post',
      description: 'Write a new post',
      icon: IconPlus,
      action: () => navigate('/app/queue', { state: { openCreateModal: true } }),
      keywords: ['new', 'compose', 'write'],
    },
    {
      id: 'bulk-upload-csv',
      label: 'Bulk Upload (CSV)',
      description: 'Import and schedule multiple posts via CSV',
      icon: IconFileImport,
      action: () => navigate('/app/queue', { state: { openCSVUpload: true } }),
      keywords: ['csv', 'bulk', 'import', 'upload', 'batch', 'spreadsheet'],
    },
    {
      id: 'ai-generate-posts',
      label: 'AI Generate Posts',
      description: 'Generate multiple draft posts with AI',
      icon: IconSparkles,
      action: () => navigate('/app/queue', { state: { openAIGenerate: true } }),
      keywords: ['ai', 'generate', 'bulk', 'drafts', 'ideas'],
    },
    {
      id: 'analytics',
      label: 'Analytics',
      description: 'View your performance metrics and insights',
      icon: IconChartLine,
      action: () => navigate('/app/analytics'),
      keywords: ['stats', 'metrics', 'performance', 'insights'],
    },
    {
      id: 'settings',
      label: 'Settings',
      description: 'Manage your account and preferences',
      icon: IconSettings,
      action: () => navigate('/app/settings'),
      keywords: ['preferences', 'account', 'profile'],
    },
    {
      id: 'upgrade',
      label: 'Plans & billing',
      description: 'Compare plans and upgrade',
      icon: IconCreditCard,
      action: () => navigate('/app/upgrade'),
      keywords: ['premium', 'pro', 'paid', 'subscription'],
    },
  ], [navigate]);

  // Filter commands based on search
  const filteredCommands = useMemo<Command[]>(() => {
    if (!search.trim()) {
      return commands;
    }

    const searchLower = search.toLowerCase();
    return commands.filter(cmd => {
      const labelMatch = cmd.label.toLowerCase().includes(searchLower);
      const descMatch = cmd.description.toLowerCase().includes(searchLower);
      const keywordMatch = cmd.keywords.some(kw => kw.includes(searchLower));
      return labelMatch || descMatch || keywordMatch;
    });
  }, [search, commands]);

  // Reset state when modal opens
  useEffect(() => {
    if (opened) {
      setSearch('');
      setSelectedIndex(0);
    }
  }, [opened]);

  // Keyboard navigation
  useEffect(() => {
    if (!opened) return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex(prev =>
            prev < filteredCommands.length - 1 ? prev + 1 : prev
          );
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex(prev => prev > 0 ? prev - 1 : prev);
          break;
        case 'Enter':
          e.preventDefault();
          if (filteredCommands[selectedIndex]) {
            filteredCommands[selectedIndex].action();
            onClose();
          }
          break;
        case 'Escape':
          e.preventDefault();
          onClose();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [opened, filteredCommands, selectedIndex, onClose]);

  // Update selected index when filtered results change
  useEffect(() => {
    if (selectedIndex >= filteredCommands.length) {
      setSelectedIndex(Math.max(0, filteredCommands.length - 1));
    }
  }, [filteredCommands, selectedIndex]);

  const CommandItem = ({ command, isSelected, onClick }: CommandItemProps): JSX.Element => {
    const Icon = command.icon;
    return (
      <UnstyledButton
        onClick={onClick}
        style={{
          width: '100%',
          padding: '12px 16px',
          borderRadius: '8px',
          backgroundColor: isSelected ? themeColors.background.hover : 'transparent',
          cursor: 'pointer',
          transition: 'background-color 0.1s ease',
        }}
      >
        <Group justify="space-between">
          <Group gap="md">
            <Icon
              size={20}
              color={isSelected ? 'var(--mantine-color-violet-6)' : themeColors.text.secondary}
            />
            <div>
              <Text size="sm" fw={500} c={themeColors.text.primary}>
                {command.label}
              </Text>
              <Text size="xs" c={themeColors.text.secondary}>
                {command.description}
              </Text>
            </div>
          </Group>
          {isSelected && (
            <Group gap={4}>
              <Kbd size="xs">↵</Kbd>
            </Group>
          )}
        </Group>
      </UnstyledButton>
    );
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      withCloseButton={false}
      size="lg"
      centered
      padding={0}
      styles={{
        content: {
          backgroundColor: themeColors.background.card,
          overflow: 'hidden',
        },
        body: {
          padding: 0,
        },
      }}
    >
      <Stack gap={0}>
        {/* Search Input */}
        <Group
          p="md"
          style={{
            borderBottom: `1px solid ${themeColors.border.primary}`,
          }}
        >
          <IconSearch size={20} color={themeColors.text.secondary} />
          <TextInput
            placeholder="Search for actions and pages..."
            value={search}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
            variant="unstyled"
            autoFocus
            styles={{
              input: {
                color: themeColors.text.primary,
                fontSize: '16px',
                '::placeholder': {
                  color: themeColors.text.tertiary,
                },
              },
              root: {
                flex: 1,
              },
            }}
          />
          <ActionIcon
            variant="subtle"
            onClick={onClose}
            size="sm"
            color={themeColors.text.secondary}
          >
            <IconX size={16} />
          </ActionIcon>
        </Group>

        {/* Results */}
        <ScrollArea style={{ maxHeight: '400px' }} p="md">
          {filteredCommands.length > 0 ? (
            <Stack gap={4}>
              {filteredCommands.map((cmd, index) => (
                <CommandItem
                  key={cmd.id}
                  command={cmd}
                  isSelected={index === selectedIndex}
                  onClick={() => {
                    cmd.action();
                    onClose();
                  }}
                />
              ))}
            </Stack>
          ) : (
            <Group justify="center" p="xl">
              <Text size="sm" c={themeColors.text.tertiary}>
                No results found for "{search}"
              </Text>
            </Group>
          )}
        </ScrollArea>

        {/* Footer with hints */}
        <Group
          justify="space-between"
          p="sm"
          style={{
            borderTop: `1px solid ${themeColors.border.primary}`,
            backgroundColor: themeColors.background.secondary,
          }}
        >
          <Group gap="md">
            <Group gap={4}>
              <Kbd size="xs">↑</Kbd>
              <Kbd size="xs">↓</Kbd>
              <Text size="xs" c={themeColors.text.tertiary}>
                Navigate
              </Text>
            </Group>
            <Group gap={4}>
              <Kbd size="xs">↵</Kbd>
              <Text size="xs" c={themeColors.text.tertiary}>
                Select
              </Text>
            </Group>
            <Group gap={4}>
              <Kbd size="xs">Esc</Kbd>
              <Text size="xs" c={themeColors.text.tertiary}>
                Close
              </Text>
            </Group>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
};

export default CommandPalette;
