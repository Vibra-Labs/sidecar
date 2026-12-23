import React from 'react';
import { Modal, Text, Group, Button, Stack } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';

export interface ConfirmModalProps {
  opened: boolean;
  /** Called when the modal is closed without confirming */
  onClose: () => void;
  onConfirm: () => void;
  title?: React.ReactNode;
  message?: React.ReactNode;
  confirmLabel?: React.ReactNode;
  cancelLabel?: React.ReactNode;
  confirmColor?: string;
  /** Show loading state on the confirm button */
  loading?: boolean;
  /** Show a warning icon for dangerous actions */
  dangerous?: boolean;
}

/** What `confirm()` accepts; unset fields fall back to the defaults. */
export interface ConfirmOptions {
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmColor?: string;
  dangerous?: boolean;
}

interface ConfirmState extends Required<ConfirmOptions> {
  opened: boolean;
  loading: boolean;
  resolve: ((confirmed: boolean) => void) | null;
}

export interface UseConfirmModalResult {
  confirm: (options?: ConfirmOptions) => Promise<boolean>;
  ConfirmDialog: () => JSX.Element;
}

/**
 * Reusable confirmation modal to replace window.confirm()
 */
export const ConfirmModal = ({
  opened,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmColor = 'red',
  loading = false,
  dangerous = false,
}: ConfirmModalProps): JSX.Element => {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Group gap="xs">
          {dangerous && <IconAlertTriangle size={20} color="var(--mantine-color-orange-6)" />}
          <Text fw={600}>{title}</Text>
        </Group>
      }
      centered
      size="sm"
    >
      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          {message}
        </Text>

        <Group justify="flex-end" gap="sm">
          <Button
            variant="subtle"
            color="gray"
            onClick={onClose}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
          <Button
            color={confirmColor}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};

/**
 * Hook for managing confirm modal state
 *
 * Usage:
 * const { confirm, ConfirmDialog } = useConfirmModal();
 *
 * const handleDelete = async () => {
 *   const confirmed = await confirm({
 *     title: 'Delete Account?',
 *     message: 'This will disconnect your account permanently.',
 *     confirmLabel: 'Delete',
 *     dangerous: true,
 *   });
 *   if (confirmed) {
 *     // Proceed with delete
 *   }
 * };
 *
 * return (
 *   <>
 *     <Button onClick={handleDelete}>Delete</Button>
 *     <ConfirmDialog />
 *   </>
 * );
 */
export const useConfirmModal = (): UseConfirmModalResult => {
  const [state, setState] = React.useState<ConfirmState>({
    opened: false,
    title: 'Confirm Action',
    message: '',
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    confirmColor: 'red',
    dangerous: false,
    loading: false,
    resolve: null,
  });

  const confirm = React.useCallback((options: ConfirmOptions = {}): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      setState({
        opened: true,
        title: options.title || 'Confirm Action',
        message: options.message || 'Are you sure you want to proceed?',
        confirmLabel: options.confirmLabel || 'Confirm',
        cancelLabel: options.cancelLabel || 'Cancel',
        confirmColor: options.confirmColor || 'red',
        dangerous: options.dangerous ?? false,
        loading: false,
        resolve,
      });
    });
  }, []);

  const handleClose = React.useCallback(() => {
    state.resolve?.(false);
    setState(prev => ({ ...prev, opened: false, resolve: null }));
  }, [state]);

  const handleConfirm = React.useCallback(() => {
    state.resolve?.(true);
    setState(prev => ({ ...prev, opened: false, resolve: null }));
  }, [state]);

  const ConfirmDialog = React.useCallback(() => (
    <ConfirmModal
      opened={state.opened}
      onClose={handleClose}
      onConfirm={handleConfirm}
      title={state.title}
      message={state.message}
      confirmLabel={state.confirmLabel}
      cancelLabel={state.cancelLabel}
      confirmColor={state.confirmColor}
      loading={state.loading}
      dangerous={state.dangerous}
    />
  ), [state, handleClose, handleConfirm]);

  return {
    confirm,
    ConfirmDialog,
  };
};
