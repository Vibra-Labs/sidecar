import React, { useEffect, useRef } from 'react';
import { Modal, Stack, Text, Button, ThemeIcon, Title } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import confetti from 'canvas-confetti';

/**
 * Marks the first scheduled post, once. Later posts are confirmed by the
 * regular success notification, so this closes itself immediately for them.
 */
export interface CelebrationModalProps {
  opened: boolean;
  onClose: () => void;
  isFirstPost?: boolean;
}

const CelebrationModal = ({ opened, onClose, isFirstPost = false }: CelebrationModalProps): JSX.Element => {
  const hasFiredRef = useRef<boolean>(false);

  useEffect(() => {
    if (!opened) {
      hasFiredRef.current = false;
      return;
    }
    if (!isFirstPost) {
      onClose();
      return;
    }
    if (hasFiredRef.current) return;
    hasFiredRef.current = true;
    try {
      confetti({ particleCount: 60, spread: 60, origin: { y: 0.6 } });
    } catch (error) {
      console.error('Confetti failed:', error);
    }
  }, [opened, isFirstPost, onClose]);

  return (
    <Modal opened={opened && isFirstPost} onClose={onClose} centered size="sm" withCloseButton={false}>
      <Stack align="center" gap="sm" py="md" ta="center">
        <ThemeIcon size={48} radius="xl" variant="light" color="green">
          <IconCheck size={26} />
        </ThemeIcon>
        <Title order={4}>Your first post is in the queue</Title>
        <Text size="sm" c="dimmed">
          Sidecar will publish it at the time you chose and email you if anything goes wrong. You can edit it from
          Posts until then.
        </Text>
        <Button onClick={onClose} mt="sm">
          Done
        </Button>
      </Stack>
    </Modal>
  );
};

export default CelebrationModal;
