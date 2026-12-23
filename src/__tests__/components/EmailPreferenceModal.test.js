import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { doc, updateDoc, onSnapshot } from 'firebase/firestore';
import EmailPreferenceModal from '../../components/EmailPreferenceModal';
import analyticsService from '../../services/analyticsService';

// firebase/firestore is mocked globally in setupTests.js (already loaded, so it can't be re-mocked here).

let mockAuth;
jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));

// Fires the "first scheduled post" milestone snapshot and waits out the 1.5s delay.
async function renderAfterFirstPost({ asked = false } = {}) {
  mockAuth = { currentUser: { uid: 'u1' }, userProfile: { emailNotificationsAsked: asked } };
  onSnapshot.mockImplementation((ref, onNext) => {
    onNext({ exists: () => true });
    return () => {};
  });
  render(<MantineProvider><EmailPreferenceModal /></MantineProvider>);
  await act(() => new Promise((resolve) => setTimeout(resolve, 1600)));
}

describe('EmailPreferenceModal', () => {
  beforeEach(() => {
    doc.mockImplementation((db, ...path) => path.join('/'));
    updateDoc.mockResolvedValue(undefined);
  });

  it('appears after the first scheduled post', async () => {
    await renderAfterFirstPost();
    expect(onSnapshot.mock.calls[0][0]).toBe('users/u1/milestones/firstScheduledPost');
    expect(await screen.findByText('Email notifications')).toBeInTheDocument();
  });

  it('never appears for users who were already asked', async () => {
    await renderAfterFirstPost({ asked: true });
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(screen.queryByText('Email notifications')).not.toBeInTheDocument();
  });

  it('Save stores the chosen preferences; marketing emails stay off unless opted in', async () => {
    await renderAfterFirstPost();

    fireEvent.click(await screen.findByRole('switch', { name: 'Weekly digest' })); // turn digest off
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updateDoc).toHaveBeenCalledTimes(1));
    const [ref, data] = updateDoc.mock.calls[0];
    expect(ref).toBe('users/u1');
    expect(data.emailNotificationsAsked).toBe(true);
    expect(data.notificationPreferences).toEqual(expect.objectContaining({
      emailAlerts: true,
      emailDigestFrequency: 'never',
      marketingEmails: false,
    }));
  });

  it('Skip records that the user was asked, without opting into marketing', async () => {
    await renderAfterFirstPost();

    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));

    await waitFor(() => expect(updateDoc).toHaveBeenCalledTimes(1));
    const data = updateDoc.mock.calls[0][1];
    expect(data.emailNotificationsAsked).toBe(true);
    expect(data.notificationPreferences.marketingEmails).toBe(false);
  });

  it('tracks each step as a labelled notification_preferences event', async () => {
    await renderAfterFirstPost();
    expect(analyticsService.trackEvent).toHaveBeenCalledWith('notification_preferences', {
      label: 'modal_shown_after_first_post',
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));

    await waitFor(() => expect(analyticsService.trackEvent).toHaveBeenCalledWith('notification_preferences', {
      label: 'skipped',
    }));
  });
});
