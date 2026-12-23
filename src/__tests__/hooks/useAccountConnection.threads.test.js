import { renderHook, act } from '@testing-library/react';
import { useAccountConnection } from '../../hooks/useAccountConnection';
import threadsApiService from '../../services/threadsApi';
import { notifications } from '@mantine/notifications';

const mockAccountContext = {
  accounts: [],
  limits: { current: 0, max: 1, canAddMore: true },
  refreshAccounts: jest.fn(),
  selectAccount: jest.fn(),
};

jest.mock('../../contexts/AccountContext', () => ({
  useAccount: () => mockAccountContext,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key) => key }),
}));

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn(), hide: jest.fn() },
}));

jest.mock('../../services/threadsApi', () => ({
  __esModule: true,
  default: { startThreadsAuth: jest.fn() },
}));
jest.mock('../../services/blueskyApi', () => ({ __esModule: true, default: { getAccounts: jest.fn() } }));
jest.mock('../../services/instagramApi', () => ({ __esModule: true, default: { getAccounts: jest.fn() } }));
jest.mock('../../services/facebookApi', () => ({ __esModule: true, default: { getAccounts: jest.fn() } }));
jest.mock('../../services/mastodonApi', () => ({ __esModule: true, default: { getAccounts: jest.fn() } }));
jest.mock('../../services/telegramApi', () => ({ __esModule: true, default: { getAccounts: jest.fn() } }));

describe('useAccountConnection - Threads connect flow', () => {
  let openSpy;
  let mockPopup;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    threadsApiService.startThreadsAuth.mockResolvedValue({ authorizationUrl: 'https://threads.net/oauth' });
    mockPopup = { closed: false, close: jest.fn() };
    openSpy = jest.spyOn(window, 'open').mockReturnValue(mockPopup);

    Object.assign(navigator, {
      clipboard: {
        writeText: jest.fn().mockResolvedValue(undefined),
      },
    });
  });

  afterEach(() => {
    openSpy.mockRestore();
    jest.useRealTimers();
  });

  test('opens OAuth directly in 1-click when user has no accounts', async () => {
    mockAccountContext.accounts = [];
    const { result } = renderHook(() => useAccountConnection());

    await act(async () => {
      result.current.connectChannel('threads');
    });

    expect(result.current.logoutModalOpen).toBe(false);
    expect(openSpy).toHaveBeenCalledWith(
      'https://threads.net/oauth',
      expect.stringMatching(/^threads-auth-/),
      expect.any(String)
    );
  });

  test('opens OAuth directly in 1-click when user already has accounts', async () => {
    mockAccountContext.accounts = [{ accountId: 'a_a' }];
    const { result } = renderHook(() => useAccountConnection());

    await act(async () => {
      result.current.connectChannel('threads');
    });

    expect(result.current.logoutModalOpen).toBe(false);
    expect(openSpy).toHaveBeenCalledWith(
      'https://threads.net/oauth',
      expect.stringMatching(/^threads-auth-/),
      expect.any(String)
    );
  });

  test('reconnectAccount opens OAuth directly in 1-click and bypasses plan limits', async () => {
    const targetAccount = { accountId: 'a_a', channelType: 'threads', handle: 'sidecar_bz' };
    mockAccountContext.accounts = [targetAccount];
    mockAccountContext.limits = { current: 1, max: 1, canAddMore: false };
    const { result } = renderHook(() => useAccountConnection());

    await act(async () => {
      await result.current.reconnectAccount(targetAccount);
    });

    expect(result.current.logoutModalOpen).toBe(false);
    expect(result.current.reconnectingAccount).toEqual(targetAccount);
    expect(threadsApiService.startThreadsAuth).toHaveBeenCalledWith(false);
    expect(openSpy).toHaveBeenCalledWith(
      'https://threads.net/oauth',
      expect.stringMatching(/^threads-auth-/),
      expect.any(String)
    );
  });

  test('shows switch-account helper notification if popup is closed before completing reconnect auth', async () => {
    const targetAccount = { accountId: 'a_a', channelType: 'threads', handle: 'sidecar_bz' };
    mockAccountContext.accounts = [targetAccount];
    const { result } = renderHook(() => useAccountConnection());

    await act(async () => {
      await result.current.reconnectAccount(targetAccount);
    });

    // Simulate user closing the OAuth popup without completing
    mockPopup.closed = true;
    act(() => {
      jest.advanceTimersByTime(1100);
    });

    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'threads-switch-helper',
        title: 'notifications.switchAccountTitle',
      })
    );
    expect(result.current.reconnectingAccount).toBeNull();
  });

  test('notifies user of mismatch if connected account handle does not match reconnect target', async () => {
    const targetAccount = { accountId: 'a_a', channelType: 'threads', handle: 'sidecar_bz' };
    mockAccountContext.accounts = [targetAccount];
    const { result } = renderHook(() => useAccountConnection());

    await act(async () => {
      await result.current.reconnectAccount(targetAccount);
    });

    // Simulate OAuth postMessage returning a different handle
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'THREADS_AUTH_SUCCESS',
            account: { id: 'other_id', handle: 'janedoe' },
          },
        })
      );
    });

    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'notifications.accountMismatchTitle',
      })
    );
  });

  test('shows accountReconnected notification if connected account matches target handle', async () => {
    const targetAccount = { accountId: 'a_a', channelType: 'threads', handle: 'sidecar_bz' };
    mockAccountContext.accounts = [targetAccount];
    const { result } = renderHook(() => useAccountConnection());

    await act(async () => {
      await result.current.reconnectAccount(targetAccount);
    });

    // Simulate OAuth postMessage returning the matching handle
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          data: {
            type: 'THREADS_AUTH_SUCCESS',
            account: { id: 'a', handle: 'sidecar_bz' },
          },
        })
      );
    });

    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'notifications.accountReconnected',
      })
    );
  });

  test('copyReconnectLink gets auth URL, writes to clipboard, and shows notification', async () => {
    const targetAccount = { accountId: 'a_a', channelType: 'threads', handle: 'sidecar_bz' };
    const { result } = renderHook(() => useAccountConnection());

    let copiedUrl;
    await act(async () => {
      copiedUrl = await result.current.copyReconnectLink(targetAccount);
    });

    expect(copiedUrl).toBe('https://threads.net/oauth');
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://threads.net/oauth');
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'notifications.linkCopied',
      })
    );
  });
});
