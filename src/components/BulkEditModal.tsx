import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Modal,
  Stack,
  Group,
  Text,
  Button,
  Textarea,
  Badge,
  Paper,
  Divider,
  Box,
  Kbd,
  Progress,
} from '@mantine/core';
import {
  IconCheck,
  IconX,
  IconChevronLeft,
  IconChevronRight,
  IconDeviceFloppy,
} from '@tabler/icons-react';
import { useTheme } from '../contexts/ThemeContext';
import { getThemeColors } from '../theme/colors';

/** A generated post being edited; extra fields are passed back to onSave untouched. */
export interface BulkEditPost {
  content?: string;
  text?: string;
  confidence?: number;
  reasoning?: string;
  [field: string]: unknown;
}

export interface BulkEditModalProps {
  opened: boolean;
  onClose: () => void;
  posts?: BulkEditPost[];
  /** isAutoSave is true for the debounced auto-save */
  onSave: (updatedPosts: BulkEditPost[], isAutoSave?: boolean) => Promise<unknown> | void;
}

/**
 * BulkEditModal - Edit multiple generated posts at once
 *
 * Features:
 * - Tab/Shift+Tab navigation between posts
 * - Auto-save with debounce
 * - Progress indicator
 * - Keyboard shortcuts
 * - Character count per post
 */
const BulkEditModal = ({ opened, onClose, posts = [], onSave }: BulkEditModalProps): JSX.Element | null => {
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  // Edited text per post index
  const [editedPosts, setEditedPosts] = useState<Record<number, string>>({});
  const [hasChanges, setHasChanges] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [autoSaving, setAutoSaving] = useState<boolean>(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initialize edited posts from props
  useEffect(() => {
    if (posts.length > 0) {
      const initial: Record<number, string> = {};
      posts.forEach((post, index) => {
        initial[index] = post.content || post.text || '';
      });
      setEditedPosts(initial);
    }
  }, [posts]);

  // Auto-focus textarea when index changes
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [currentIndex]);

  // Auto-save with debounce
  const triggerAutoSave = useCallback((): void => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = setTimeout(async () => {
      setAutoSaving(true);
      try {
        const updatedPosts = posts.map((post, index) => ({
          ...post,
          content: editedPosts[index] || post.content || post.text,
          text: editedPosts[index] || post.content || post.text,
        }));

        await onSave(updatedPosts, true); // true flag indicates auto-save
        setHasChanges(false);
      } catch (error) {
        console.error('Auto-save failed:', error);
      } finally {
        setAutoSaving(false);
      }
    }, 2000); // Auto-save after 2 seconds of no typing
  }, [posts, editedPosts, onSave]);

  // Clean up auto-save timer on unmount
  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  // Handle content change with auto-save debounce
  const handleContentChange = (value: string): void => {
    setEditedPosts(prev => ({
      ...prev,
      [currentIndex]: value
    }));
    setHasChanges(true);
    triggerAutoSave();
  };

  // Navigate to next post
  const goToNext = (): void => {
    if (currentIndex < posts.length - 1) {
      setCurrentIndex(currentIndex + 1);
    }
  };

  // Navigate to previous post
  const goToPrevious = (): void => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    }
  };

  // Handle keyboard shortcuts
  useEffect(() => {
    if (!opened) return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      // Tab - next post
      if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        // Only if not in textarea or at the end of textarea content
        const textarea = textareaRef.current;
        if (textarea) {
          const atEnd = textarea.selectionStart === textarea.value.length;
          if (atEnd && currentIndex < posts.length - 1) {
            e.preventDefault();
            goToNext();
          }
        }
      }

      // Shift+Tab - previous post
      if (e.key === 'Tab' && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const textarea = textareaRef.current;
        if (textarea) {
          const atStart = textarea.selectionStart === 0;
          if (atStart && currentIndex > 0) {
            e.preventDefault();
            goToPrevious();
          }
        }
      }

      // Cmd/Ctrl + S - Save
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        handleSave();
      }

      // Escape - Close (with confirmation if changes)
      if (e.key === 'Escape') {
        if (hasChanges) {
          const confirm = window.confirm('You have unsaved changes. Are you sure you want to close?');
          if (confirm) {
            onClose();
          }
        } else {
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, currentIndex, hasChanges, posts.length]);

  // Save all changes
  const handleSave = async (): Promise<void> => {
    setSaving(true);
    try {
      const updatedPosts = posts.map((post, index) => ({
        ...post,
        content: editedPosts[index] || post.content || post.text,
        text: editedPosts[index] || post.content || post.text,
      }));

      await onSave(updatedPosts);
      setHasChanges(false);
      onClose();
    } catch (error) {
      console.error('Failed to save posts:', error);
    } finally {
      setSaving(false);
    }
  };

  if (posts.length === 0) return null;

  const currentPost = posts[currentIndex];
  const currentContent = editedPosts[currentIndex] || '';
  const charCount = currentContent.length;
  const maxChars = 500;
  const charWarning = charCount > maxChars * 0.9;

  const progress = ((currentIndex + 1) / posts.length) * 100;
  const editedCount = Object.values(editedPosts).filter(
    (content, index) => content !== (posts[index]?.content || posts[index]?.text || '')
  ).length;

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (hasChanges) {
          const confirm = window.confirm('You have unsaved changes. Are you sure you want to close?');
          if (confirm) onClose();
        } else {
          onClose();
        }
      }}
      size="xl"
      title={
        <Group gap="md">
          <Text fw={600} size="lg">Bulk Edit Posts</Text>
          <Badge color="violet" variant="light">
            {currentIndex + 1} of {posts.length}
          </Badge>
          {editedCount > 0 && (
            <Badge color="orange" variant="light">
              {editedCount} edited
            </Badge>
          )}
          {autoSaving && (
            <Badge color="blue" variant="light" leftSection={<IconDeviceFloppy size={12} />}>
              Auto-saving...
            </Badge>
          )}
        </Group>
      }
      styles={{
        header: {
          borderBottom: `1px solid ${themeColors.border.primary}`,
        },
      }}
    >
      <Stack gap="md">
        {/* Progress Bar */}
        <Box>
          <Group justify="space-between" mb={4}>
            <Text size="xs" c="dimmed">Progress</Text>
            <Text size="xs" c="dimmed">{Math.round(progress)}%</Text>
          </Group>
          <Progress value={progress} size="sm" color="violet" />
        </Box>

        {/* Navigation */}
        <Group justify="space-between">
          <Button
            variant="light"
            leftSection={<IconChevronLeft size={16} />}
            onClick={goToPrevious}
            disabled={currentIndex === 0}
            size="sm"
          >
            Previous
          </Button>

          <Group gap="xs">
            <Kbd size="sm">Tab</Kbd>
            <Text size="xs" c="dimmed">or</Text>
            <Kbd size="sm">Shift</Kbd>
            <Text size="xs" c="dimmed">+</Text>
            <Kbd size="sm">Tab</Kbd>
            <Text size="xs" c="dimmed">to navigate</Text>
          </Group>

          <Button
            variant="light"
            rightSection={<IconChevronRight size={16} />}
            onClick={goToNext}
            disabled={currentIndex === posts.length - 1}
            size="sm"
          >
            Next
          </Button>
        </Group>

        <Divider />

        {/* Editor */}
        <Paper
          p="md"
          withBorder
          style={{
            backgroundColor: themeColors.background.card,
            borderColor: 'var(--mantine-color-violet-6)',
            borderWidth: '2px',
            boxShadow: '0 0 0 2px rgba(109, 40, 217, 0.1)',
          }}
        >
          <Stack gap="sm">
            {/* Post metadata */}
            <Group justify="space-between">
              <Group gap="xs">
                <Badge size="sm" variant="filled" color="violet">
                  Editing Post #{currentIndex + 1}
                </Badge>
                <Badge size="sm" variant="dot" color={(currentPost.confidence ?? 0) >= 0.8 ? 'green' : 'yellow'}>
                  Confidence: {Math.round((currentPost.confidence || 0.5) * 100)}%
                </Badge>
              </Group>
              <Group gap="xs">
                <Text size="sm" c={charWarning ? 'orange' : 'dimmed'}>
                  {charCount}/{maxChars} characters
                </Text>
                {charCount > maxChars && (
                  <Badge size="sm" color="red">Over limit</Badge>
                )}
              </Group>
            </Group>

            {/* Content editor */}
            <Textarea
              ref={textareaRef}
              value={currentContent}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => handleContentChange(e.target.value)}
              placeholder="Edit your post content..."
              minRows={8}
              maxRows={12}
              autosize
              styles={{
                input: {
                  fontSize: '14px',
                  lineHeight: 1.6,
                }
              }}
            />

            {/* AI Reasoning */}
            {currentPost.reasoning && (
              <Paper p="sm" withBorder style={{
                backgroundColor: colorScheme === 'dark' ? '#1a1a1a' : '#f8f9fa',
                borderLeft: '3px solid var(--mantine-color-violet-6)'
              }}>
                <Text size="xs" fw={600} c="dimmed" mb={4}>AI Reasoning:</Text>
                <Text size="xs" c="dimmed" style={{ fontStyle: 'italic' }}>
                  {currentPost.reasoning}
                </Text>
              </Paper>
            )}
          </Stack>
        </Paper>

        {/* Save Actions */}
        <Divider />

        <Group justify="space-between">
          <Group gap="xs">
            <Text size="xs" c="dimmed">
              Use
            </Text>
            <Kbd size="sm">⌘</Kbd>
            <Text size="xs" c="dimmed">+</Text>
            <Kbd size="sm">S</Kbd>
            <Text size="xs" c="dimmed">to save</Text>
          </Group>

          <Group>
            <Button
              variant="default"
              onClick={onClose}
              leftSection={<IconX size={16} />}
            >
              Cancel
            </Button>
            <Button
              color="violet"
              onClick={handleSave}
              loading={saving}
              disabled={!hasChanges}
              leftSection={<IconCheck size={16} />}
            >
              Save All Changes
            </Button>
          </Group>
        </Group>

        {/* Keyboard shortcuts help */}
        <Paper p="sm" style={{ backgroundColor: colorScheme === 'dark' ? '#1a1a1a' : '#f8f9fa' }}>
          <Text size="xs" c="dimmed">
            <strong>Tips:</strong> Changes auto-save 2 seconds after you stop typing.
            Press Tab at the end of content to go to next post.
            Press Shift+Tab at the start to go to previous post.
            Use Cmd/Ctrl+S to save immediately.
          </Text>
        </Paper>
      </Stack>
    </Modal>
  );
};

export default BulkEditModal;
