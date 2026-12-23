/**
 * PostCreatorModal behavior: what the user can publish, and what gets sent.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter } from 'react-router-dom';
import PostCreatorModal from '../../components/PostCreator/PostCreatorModal';
import aiAnalysisService from '../../services/aiAnalysisService';

let mockAccounts = [];

// CRA's resetMocks wipes the global jest.fn() context mocks, so use plain functions here.
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ currentUser: { uid: 'u1' }, isEmailPasswordUser: false, emailVerified: true }),
}));
jest.mock('../../contexts/AccountContext', () => ({ useAccount: () => ({ accounts: mockAccounts }) }));
jest.mock('../../contexts/BrandSetContext', () => ({ useBrandSets: () => ({ selectedSet: null, hasBrandSets: false }) }));
jest.mock('../../contexts/ThemeContext', () => ({ useTheme: () => ({ colorScheme: 'dark' }) }));
jest.mock('../../contexts/CelebrationContext', () => ({ useCelebration: () => ({ showCelebration: () => {} }) }));
jest.mock('../../theme/colors', () => ({
  getThemeColors: () => ({ background: { modal: '#000', card: '#111' }, border: { primary: '#333' }, text: {} }),
  colors: { primary: { 600: '#6d28d9' } },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => (opts?.defaultValue || key).replace(/\{\{(\w+)\}\}/g, (_, k) => opts?.[k] ?? ''),
  }),
}));
jest.mock('@emoji-mart/data', () => ({}));
jest.mock('@emoji-mart/react', () => () => null);
jest.mock('@mantine/notifications', () => ({ notifications: { show: jest.fn(), hide: jest.fn() } }));
jest.mock('../../services/aiAnalysisService', () => ({
  __esModule: true,
  default: { scheduleGeneratedPosts: jest.fn(), publishNow: jest.fn() },
}));
jest.mock('../../services/progressTracking', () => ({
  __esModule: true,
  default: { hasScheduledAnyPost: async () => true, trackMilestone: async () => {}, trackAppUsage: async () => {} },
}));
jest.mock('../../services/mediaUploadService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/aiTextGeneration', () => ({ __esModule: true, default: {} }));

const THREADS = { accountId: 'th-1', channelType: 'threads', handle: 'me_threads' };
const BLUESKY = { accountId: 'bs-1', channelType: 'bluesky', handle: 'me.bsky' };
const INSTAGRAM = { accountId: 'ig-1', channelType: 'instagram', handle: 'me_insta' };

function renderComposer({ accounts, preferredAccountId, onOpenBulkUpload, onOpenAIGenerate } = {}) {
  mockAccounts = accounts;
  const onClose = jest.fn();
  const onPostCreated = jest.fn();
  render(
    <MemoryRouter>
      <MantineProvider>
        <PostCreatorModal
          opened
          onClose={onClose}
          onPostCreated={onPostCreated}
          preferredAccountId={preferredAccountId}
          onOpenBulkUpload={onOpenBulkUpload}
          onOpenAIGenerate={onOpenAIGenerate}
        />
      </MantineProvider>
    </MemoryRouter>
  );
  return { onClose, onPostCreated };
}

const typePost = (text) => fireEvent.change(screen.getByLabelText('Post text'), { target: { value: text } });
const postButton = () => screen.getByRole('button', { name: 'Post now' });
// Accounts live behind the header's networks pill
const selectAccount = (handle) => {
  if (!screen.queryByRole('button', { name: `@${handle}` })) {
    fireEvent.click(screen.getByRole('button', { name: /Change networks/ }));
  }
  fireEvent.click(screen.getByRole('button', { name: `@${handle}` }));
};

describe('PostCreatorModal', () => {
  beforeEach(() => {
    localStorage.clear();
    aiAnalysisService.scheduleGeneratedPosts.mockResolvedValue({ success: true });
  });

  it('blocks posting when the text is over a selected platform\'s limit, and unblocks once shortened', () => {
    renderComposer({ accounts: [THREADS, BLUESKY] });
    selectAccount(BLUESKY.handle); // Threads (500) + Bluesky (300)

    typePost('a'.repeat(301));
    expect(postButton()).toBeDisabled();
    expect(screen.getByText(/Too long for Bluesky \(300\)/)).toBeInTheDocument();

    typePost('a'.repeat(300));
    expect(postButton()).toBeEnabled();
    expect(screen.queryByText(/Too long for/)).not.toBeInTheDocument();
  });

  it('allows the same long text when only the platform with the higher limit is selected', () => {
    renderComposer({ accounts: [THREADS, BLUESKY] });
    typePost('a'.repeat(400));
    expect(postButton()).toBeEnabled();
  });

  it('cannot post with no account selected or with empty text', () => {
    renderComposer({ accounts: [THREADS] });
    expect(postButton()).toBeDisabled(); // empty text

    typePost('Hello');
    expect(postButton()).toBeEnabled();

    selectAccount(THREADS.handle); // deselect
    expect(postButton()).toBeDisabled();
  });

  it('blocks Instagram posts without media', () => {
    renderComposer({ accounts: [INSTAGRAM] });
    typePost('Caption only');
    expect(postButton()).toBeDisabled();
    expect(screen.getByText('Instagram needs at least 1 image or video.')).toBeInTheDocument();
  });

  it('Post now sends the text to every selected account and closes', async () => {
    const { onClose, onPostCreated } = renderComposer({ accounts: [THREADS, BLUESKY] });
    selectAccount(BLUESKY.handle);
    typePost('Hello world');

    fireEvent.click(postButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(aiAnalysisService.scheduleGeneratedPosts).toHaveBeenCalledTimes(1);
    const posts = aiAnalysisService.scheduleGeneratedPosts.mock.calls[0][0];
    expect(posts.map(p => [p.accountId, p.channelType, p.content])).toEqual([
      ['th-1', 'threads', 'Hello world'],
      ['bs-1', 'bluesky', 'Hello world'],
    ]);
    // Cross-posts are grouped so they can be managed together
    expect(posts[0].crossPostGroupId).toBeTruthy();
    expect(posts[0].crossPostGroupId).toBe(posts[1].crossPostGroupId);
    expect(onPostCreated).toHaveBeenCalled();
  });

  it('per-platform text: each account gets its own edited version', async () => {
    const { onClose } = renderComposer({ accounts: [THREADS, BLUESKY] });
    selectAccount(BLUESKY.handle);
    typePost('Shared text');

    fireEvent.click(screen.getByRole('button', { name: 'Edit per network' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Bluesky' }));
    fireEvent.change(screen.getByPlaceholderText('Write content for Bluesky...'), { target: { value: 'Short for Bluesky' } });
    fireEvent.click(postButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const posts = aiAnalysisService.scheduleGeneratedPosts.mock.calls[0][0];
    expect(Object.fromEntries(posts.map(p => [p.channelType, p.content]))).toEqual({
      threads: 'Shared text',
      bluesky: 'Short for Bluesky',
    });
  });

  it('counts against the tightest selected network and turns red when over', () => {
    renderComposer({ accounts: [THREADS, BLUESKY] });
    selectAccount(BLUESKY.handle);
    typePost('a'.repeat(301));

    const count = screen.getByText(/301 \/ 300/);
    expect(count).toHaveClass('sc-count-over');
    expect(count).toHaveTextContent('Tightest limit is Bluesky');
  });

  it('the header pill names the selected networks', () => {
    renderComposer({ accounts: [THREADS, BLUESKY] });
    selectAccount(BLUESKY.handle);
    expect(screen.getByRole('button', { name: 'Posting to Threads, Bluesky. Change networks' })).toHaveTextContent('2 networks');
  });

  it('the split button menu switches to the queue', async () => {
    renderComposer({ accounts: [THREADS] });
    typePost('Hello');

    fireEvent.click(screen.getByRole('button', { name: 'More scheduling options' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add to queue' }));

    expect(await screen.findByRole('button', { name: 'Add to queue' })).toBeInTheDocument();
    expect(screen.getByText(/Next open slot:/)).toBeInTheDocument();
  });

  it('marks a network tab as edited once its text differs', () => {
    renderComposer({ accounts: [THREADS, BLUESKY] });
    selectAccount(BLUESKY.handle);
    typePost('Shared text');

    fireEvent.click(screen.getByRole('button', { name: 'Edit per network' }));
    const blueskyTab = screen.getByRole('tab', { name: 'Bluesky' });
    fireEvent.click(blueskyTab);
    fireEvent.change(screen.getByPlaceholderText('Write content for Bluesky...'), { target: { value: 'Short' } });

    expect(screen.getByRole('tab', { name: 'Bluesky edited' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Threads' })).toBeInTheDocument();
  });

  it('asks before discarding unsaved text, and keeps the draft on "Keep editing"', async () => {
    const { onClose } = renderComposer({ accounts: [THREADS] });
    typePost('Draft I care about');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));

    await waitFor(() => expect(screen.queryByText('Discard this post?')).not.toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Post text')).toHaveValue('Draft I care about');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('provides a Bulk create dropdown in header to open CSV upload or AI generation', async () => {
    const onOpenBulkUpload = jest.fn();
    const onOpenAIGenerate = jest.fn();
    const { onClose } = renderComposer({ accounts: [THREADS], onOpenBulkUpload, onOpenAIGenerate });

    const bulkButton = screen.getByRole('button', { name: 'Bulk creation options' });
    expect(bulkButton).toBeInTheDocument();

    fireEvent.click(bulkButton);
    const importItem = await screen.findByRole('menuitem', { name: 'Import CSV (Bulk upload)' });
    expect(importItem).toBeInTheDocument();
    const aiItem = screen.getByRole('menuitem', { name: 'AI generate drafts' });
    expect(aiItem).toBeInTheDocument();

    fireEvent.click(importItem);
    expect(onClose).toHaveBeenCalled();
    expect(onOpenBulkUpload).toHaveBeenCalled();
  });
});
