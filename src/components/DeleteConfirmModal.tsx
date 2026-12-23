import React from 'react';
import { Modal, Button, Group, Stack, Text } from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

export interface DeleteConfirmModalProps {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title?: React.ReactNode;
  message?: React.ReactNode;
  confirmLabel?: React.ReactNode;
  loading?: boolean;
}

const DeleteConfirmModal = ({
  opened,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  loading = false,
}: DeleteConfirmModalProps): JSX.Element => {
  const { t } = useTranslation();

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={<Text fw={600}>{title || t('deleteConfirm.title', { defaultValue: 'Delete Post?' })}</Text>}
      centered
      size="sm"
    >
      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          {message || t('deleteConfirm.message', { defaultValue: 'This action cannot be undone. The post will be permanently removed from your queue.' })}
        </Text>

        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={loading}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button
            color="red"
            onClick={onConfirm}
            loading={loading}
            leftSection={!loading && <IconTrash size={16} />}
          >
            {confirmLabel || t('deleteConfirm.confirm', { defaultValue: 'Delete' })}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};

export default DeleteConfirmModal;
