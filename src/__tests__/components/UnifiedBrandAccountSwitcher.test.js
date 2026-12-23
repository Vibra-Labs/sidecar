import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import { UnifiedBrandAccountSwitcher } from '../../components/BrandSelector/UnifiedBrandAccountSwitcher';

const mockSelectBrandSet = jest.fn();
const mockSelectAccount = jest.fn();
let mockAccountState;
let mockBrandState;

// Render default English text (with {{vars}}) instead of raw keys
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => {
      const text = typeof opts === 'string' ? opts : opts?.defaultValue || key;
      return typeof opts === 'object' ? text.replace(/\{\{(\w+)\}\}/g, (_, name) => opts[name]) : text;
    },
  }),
}));

jest.mock('../../contexts/BrandSetContext', () => ({
  useBrandSets: () => mockBrandState,
}));

jest.mock('../../contexts/AccountContext', () => ({
  useAccount: () => mockAccountState,
}));

const PERSONAL = { id: 'b1', name: 'Personal', color: '#e11d48', slots: { a: 'acc-1', b: 'acc-2', c: 'acc-3' } };
const SIDECAR = { id: 'b2', name: 'Sidecar', slots: { a: 'acc-1' } };

const ACCOUNTS = [
  { accountId: 'acc-1', displayName: 'Jane Doe', handle: 'janedoe', channelType: 'threads' },
  { accountId: 'acc-2', displayName: 'Edgar', handle: 'janedoe.bsky.social', channelType: 'bluesky' },
  { accountId: 'acc-3', displayName: 'Sidecar bz', handle: 'Sidecar bz', channelType: 'facebook' },
];

function renderSwitcher() {
  return renderWithProviders(<UnifiedBrandAccountSwitcher onCreateBrand={jest.fn()} onAddAccount={jest.fn()} />);
}

function brandState(brandSets, selectedSet) {
  return {
    brandSets,
    selectedSet,
    selectedSetId: selectedSet.id,
    selectBrandSet: mockSelectBrandSet,
    loading: false,
    canCreateMore: true,
    isAdmin: false,
  };
}

async function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: /Personal|Sidecar/ }));
  return screen.findByRole('menu');
}

describe('UnifiedBrandAccountSwitcher', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBrandState = brandState([PERSONAL, SIDECAR], PERSONAL);
    mockAccountState = { accounts: ACCOUNTS, selectedAccountId: 'all', selectAccount: mockSelectAccount, isAllAccounts: true };
  });

  test('the button shows the brand set, then what is shown', () => {
    renderSwitcher();
    const trigger = screen.getByRole('button', { name: /Personal/ });
    expect(trigger).toHaveTextContent('All accounts · 3');
  });

  test('a selected account shows its name under the brand set, without a fake @handle', () => {
    mockAccountState = { ...mockAccountState, selectedAccountId: 'acc-3', isAllAccounts: false };
    renderSwitcher();
    const trigger = screen.getByRole('button', { name: /Personal/ });
    expect(trigger).toHaveTextContent('Sidecar bz · Facebook');
    expect(trigger).not.toHaveTextContent('@Sidecar bz');
  });

  test('opens on the brand sets, not the accounts', async () => {
    renderSwitcher();
    await openMenu();
    expect(screen.getByRole('menuitem', { name: /Personal\s*3 accounts/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Sidecar\s*1 account/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /New brand set/ })).toBeInTheDocument();
    expect(screen.queryByText('Jane Doe')).not.toBeInTheDocument();
  });

  test('picking a brand set shows all of its accounts', async () => {
    mockAccountState = { ...mockAccountState, selectedAccountId: 'acc-2', isAllAccounts: false };
    renderSwitcher();
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Sidecar\s*1 account/ }));
    expect(mockSelectBrandSet).toHaveBeenCalledWith('b2');
    expect(mockSelectAccount).toHaveBeenCalledWith('all');
  });

  test('re-picking the current set also goes back to all accounts', async () => {
    mockAccountState = { ...mockAccountState, selectedAccountId: 'acc-2', isAllAccounts: false };
    renderSwitcher();
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Personal\s*3 accounts/ }));
    expect(mockSelectAccount).toHaveBeenCalledWith('all');
  });

  test('the "Showing" row opens the accounts so one can be picked, and Back returns', async () => {
    renderSwitcher();
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Showing: All accounts/ }));

    fireEvent.click(await screen.findByText('Jane Doe'));
    expect(mockSelectAccount).toHaveBeenCalledWith('acc-1');
  });

  test('Back from the accounts returns to the brand sets', async () => {
    renderSwitcher();
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Showing: All accounts/ }));
    expect(await screen.findByText('@janedoe.bsky.social')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /Back/ }));
    expect(await screen.findByRole('menuitem', { name: /Sidecar\s*1 account/ })).toBeInTheDocument();
  });
});
