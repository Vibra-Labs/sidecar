import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ActionIcon,
  Menu,
  Modal,
  Stack,
  Textarea,
  Button,
  Group,
  Text,
  Box,
  Tooltip,
  Select,
} from '@mantine/core';
import {
  IconHelp,
  IconSend,
  IconBook,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useMediaQuery } from '@mantine/hooks';
import { useAuth } from '../contexts/AuthContext';
import { getApiBaseUrl } from '../services/api';

const PHONE_QUERY = '(max-width: 768px)';

// On phones the button sits tighter in the corner (clear of the home indicator / notch), and the
// app's main content gets extra bottom padding so its last items can scroll out from under the button.
const LAYOUT_CSS = `
.sc-help-fab {
  position: fixed;
  bottom: 16px;
  right: 16px;
  z-index: 200;
}
@media ${PHONE_QUERY} {
  .sc-help-fab {
    bottom: calc(8px + env(safe-area-inset-bottom, 0px));
    right: calc(8px + env(safe-area-inset-right, 0px));
  }
  #main-content {
    padding-bottom: calc(56px + env(safe-area-inset-bottom, 0px));
  }
}
`;

interface RateLimitBody {
  retryAfter: number;
}

const FloatingHelpButton = (): JSX.Element => {
  const isPhone = useMediaQuery(PHONE_QUERY);
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const [feedbackModalOpen, setFeedbackModalOpen] = useState<boolean>(false);
  const [feedbackText, setFeedbackText] = useState<string>('');
  const [feedbackCategory, setFeedbackCategory] = useState<string | null>('general');
  const [submittingFeedback, setSubmittingFeedback] = useState<boolean>(false);

  const handleFeedbackSubmit = async (): Promise<void> => {
    if (!feedbackText.trim()) {
      notifications.show({
        title: 'Empty Feedback',
        message: 'Please enter some feedback before submitting.',
        color: 'orange',
      });
      return;
    }

    setSubmittingFeedback(true);
    try {
      // Get fresh token (force refresh if needed)
      const token = await currentUser?.getIdToken(true);
      if (!token) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(`${getApiBaseUrl()}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          feedback: feedbackText.trim(),
          category: feedbackCategory,
          page: window.location.pathname,
          userAgent: navigator.userAgent,
        }),
      });

      if (response.status === 401) {
        notifications.show({
          title: 'Session Expired',
          message: 'Please refresh the page and try again.',
          color: 'orange',
        });
        return;
      }

      if (response.status === 429) {
        const data: RateLimitBody = await response.json();
        notifications.show({
          title: 'Rate Limited',
          message: `Too many submissions. Please wait ${Math.ceil(data.retryAfter / 60)} minutes.`,
          color: 'orange',
        });
        return;
      }

      if (!response.ok) {
        throw new Error('Failed to submit feedback');
      }

      notifications.show({
        title: 'Feedback sent',
        message: 'Thanks for telling us.',
        color: 'green',
      });

      setFeedbackModalOpen(false);
      setFeedbackText('');
      setFeedbackCategory('general');
    } catch (error) {
      console.error('Failed to submit feedback:', error);
      notifications.show({
        title: 'Submission Failed',
        message: 'Failed to send feedback. Please try again.',
        color: 'red',
      });
    } finally {
      setSubmittingFeedback(false);
    }
  };

  return (
    <>
      <style>{LAYOUT_CSS}</style>

      {/* Help & feedback button */}
      <Box className="sc-help-fab">
        <Menu shadow="md" width={200} position="top-end">
          <Menu.Target>
            <Tooltip label="Help & feedback" position="left">
              <ActionIcon size={isPhone ? 34 : 40} radius="xl" variant="default" aria-label="Help and feedback">
                <IconHelp size={isPhone ? 18 : 20} />
              </ActionIcon>
            </Tooltip>
          </Menu.Target>

          <Menu.Dropdown>
            <Menu.Item leftSection={<IconBook size={16} />} onClick={() => navigate('/help')}>
              Help Center
            </Menu.Item>
            <Menu.Item leftSection={<IconSend size={16} />} onClick={() => setFeedbackModalOpen(true)}>
              Send feedback
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Box>

      {/* Feedback Modal */}
      <Modal
        opened={feedbackModalOpen}
        onClose={() => setFeedbackModalOpen(false)}
        title={<Text fw={600}>Send feedback</Text>}
        size="md"
        centered
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            Tell us what's broken, confusing, or missing.
          </Text>

          <Select
            label="Category"
            placeholder="Select a category"
            value={feedbackCategory}
            onChange={setFeedbackCategory}
            data={[
              { value: 'general', label: 'General Feedback' },
              { value: 'bug', label: 'Bug Report' },
              { value: 'feature', label: 'Feature Request' },
              { value: 'ui', label: 'UI/UX Suggestion' },
              { value: 'performance', label: 'Performance Issue' },
            ]}
          />

          <Textarea
            placeholder="Tell us what you think..."
            value={feedbackText}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setFeedbackText(e.target.value)}
            minRows={4}
            maxRows={8}
            autoFocus
          />

          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setFeedbackModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleFeedbackSubmit} loading={submittingFeedback}>
              Send feedback
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};

export default FloatingHelpButton;
