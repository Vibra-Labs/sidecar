import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import MobileQueue from '../../components/queue/MobileQueue';

// Render default English text (with {{vars}}) instead of raw keys
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => {
      const text = typeof opts === 'string' ? opts : opts?.defaultValue || key;
      return typeof opts === 'object' ? text.replace(/\{\{(\w+)\}\}/g, (_, name) => opts[name]) : text;
    },
  }),
}));

jest.mock('../../contexts/AccountContext', () => ({
  useAccount: () => ({ accounts: [] }),
}));

const NOW = new Date();
const inHours = (h) => new Date(NOW.getTime() + h * 3600000).toISOString();

const POSTS = [
  { id: 'p2', content: 'Later post', scheduledFor: inHours(30), channelType: 'threads' },
  { id: 'p1', content: 'Sooner post', scheduledFor: inHours(1), channelType: 'bluesky' },
];
const DRAFTS = [
  { id: 'd1', content: 'Draft one' },
  { id: 'd2', content: 'Draft two' },
];

function renderMobile(props = {}) {
  const handlers = {
    onCreate: jest.fn(),
    onOpenPost: jest.fn(),
    onEditDraft: jest.fn(),
    onRemoveDraft: jest.fn(),
    onScheduleAllDrafts: jest.fn(),
  };
  renderWithProviders(<MobileQueue posts={POSTS} drafts={DRAFTS} {...handlers} {...props} />);
  return handlers;
}

describe('MobileQueue', () => {
  test('shows one action, no tabs and no extra menus', () => {
    renderMobile();
    expect(screen.getAllByRole('button', { name: /New post/ })).toHaveLength(1);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /More/ })).not.toBeInTheDocument();
  });

  test('lists upcoming posts soonest first, and tapping one opens it', () => {
    const { onOpenPost } = renderMobile();
    const sooner = screen.getByRole('button', { name: /Sooner post/ });
    const later = screen.getByRole('button', { name: /Later post/ });
    expect(sooner.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(sooner);
    expect(onOpenPost).toHaveBeenCalledWith(POSTS[1]);
  });

  test('drafts show as one card that opens the drafts view', () => {
    renderMobile();
    expect(screen.queryByDisplayValue('Draft one')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /2 drafts ready/ }));
    expect(screen.getByDisplayValue('Draft one')).toBeInTheDocument();
    expect(screen.queryByText('Sooner post')).not.toBeInTheDocument();
  });

  test('drafts can be edited, removed and all scheduled at once', () => {
    const { onEditDraft, onRemoveDraft, onScheduleAllDrafts } = renderMobile();
    fireEvent.click(screen.getByRole('button', { name: /2 drafts ready/ }));

    fireEvent.change(screen.getByDisplayValue('Draft one'), { target: { value: 'Draft one!' } });
    expect(onEditDraft).toHaveBeenCalledWith('d1', 'Draft one!');

    fireEvent.click(screen.getByRole('button', { name: 'Remove draft 2' }));
    expect(onRemoveDraft).toHaveBeenCalledWith('d2');

    fireEvent.click(screen.getByRole('button', { name: 'Schedule all 2' }));
    expect(onScheduleAllDrafts).toHaveBeenCalled();
  });

  test('Back returns from drafts to the queue', () => {
    renderMobile();
    fireEvent.click(screen.getByRole('button', { name: /2 drafts ready/ }));
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(screen.getByText('Sooner post')).toBeInTheDocument();
  });

  test('no drafts card when there are no drafts, and a short empty message', () => {
    renderMobile({ posts: [], drafts: [] });
    expect(screen.queryByRole('button', { name: /drafts ready/ })).not.toBeInTheDocument();
    expect(screen.getByText('Nothing scheduled yet.')).toBeInTheDocument();
  });
});
