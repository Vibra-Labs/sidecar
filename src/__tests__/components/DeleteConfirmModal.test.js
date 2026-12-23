import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import DeleteConfirmModal from '../../components/DeleteConfirmModal';

// Global i18n mock returns keys: 'common.cancel' / 'deleteConfirm.confirm'.
function renderModal(props = {}) {
  const onClose = jest.fn();
  const onConfirm = jest.fn();
  render(
    <MantineProvider>
      <DeleteConfirmModal opened onClose={onClose} onConfirm={onConfirm} {...props} />
    </MantineProvider>
  );
  return { onClose, onConfirm };
}

describe('DeleteConfirmModal', () => {
  it('only the confirm button triggers the delete', () => {
    const { onClose, onConfirm } = renderModal();

    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'deleteConfirm.confirm' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cannot be cancelled while the delete is in flight', () => {
    renderModal({ loading: true });
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeDisabled();
  });
});
