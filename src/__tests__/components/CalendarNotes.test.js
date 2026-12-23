import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import CalendarNotes from '../../components/CalendarNotes';

jest.mock('../../contexts/ThemeContext', () => ({ useTheme: () => ({ colorScheme: 'dark' }) }));
jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'u1' } }) }));
jest.mock('../../theme/colors', () => ({
  getThemeColors: () => ({ background: { card: '#111' }, text: {}, border: { primary: '#333' }, accent: {} }),
}));
jest.mock('@mantine/notifications', () => ({ notifications: { show: jest.fn() } }));

const STORAGE_KEY = 'sidecar_calendar_notes';

const renderNotes = () => render(
  <MantineProvider>
    <CalendarNotes hideCollapseButton />
  </MantineProvider>
);

describe('CalendarNotes', () => {
  // The shared setup swaps localStorage for blank jest.fn()s; use a real in-memory store.
  beforeEach(() => {
    let store = {};
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: jest.fn((k) => (k in store ? store[k] : null)),
        setItem: jest.fn((k, v) => { store[k] = String(v); }),
        removeItem: jest.fn((k) => { delete store[k]; }),
        clear: jest.fn(() => { store = {}; }),
      },
    });
  });

  it('a created note is saved and still there after reload', async () => {
    const { unmount } = renderNotes();

    fireEvent.click(screen.getByRole('button', { name: 'Add Note' }));
    fireEvent.change(await screen.findByPlaceholderText('Enter note title'), { target: { value: 'Launch week ideas' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Note' }));

    expect(await screen.findByText('Launch week ideas')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY))).toEqual([
      expect.objectContaining({ title: 'Launch week ideas', createdBy: 'u1' }),
    ]);

    unmount();
    renderNotes();
    expect(await screen.findByText('Launch week ideas')).toBeInTheDocument();
  });

  it('does not save a note without a title', async () => {
    renderNotes();

    fireEvent.click(screen.getByRole('button', { name: 'Add Note' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create Note' }));

    await waitFor(() => expect(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')).toEqual([]));
    expect(screen.getByText('No notes found')).toBeInTheDocument();
  });

  it('deleting the last note stays deleted after reload', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{
      id: 'n1', title: 'Only note', content: '', date: new Date().toISOString(), createdAt: new Date().toISOString(),
      category: 'idea', priority: 'medium', visibility: 'personal', recurrence: 'none', tags: [], linkedPostIds: [],
    }]));
    const { unmount } = renderNotes();

    fireEvent.click(await screen.findByRole('button', { name: 'Note options' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /delete/i }));
    await waitFor(() => expect(screen.queryByText('Only note')).not.toBeInTheDocument());

    unmount();
    renderNotes();
    expect(await screen.findByText('No notes found')).toBeInTheDocument();
    expect(screen.queryByText('Only note')).not.toBeInTheDocument();
  });
});
