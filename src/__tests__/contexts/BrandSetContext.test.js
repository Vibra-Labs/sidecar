import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Unmock BrandSetContext to test the real implementation
jest.unmock('../../contexts/BrandSetContext');

import { BrandSetProvider, useBrandSets } from '../../contexts/BrandSetContext';
import brandSetService from '../../services/brandSetService';
import adminService from '../../services/adminService';
import { AuthProvider } from '../../contexts/AuthContext';

import { onAuthStateChanged } from 'firebase/auth';

// Mock services
jest.mock('../../services/brandSetService');
jest.mock('../../services/adminService');

// Back the global jest.fn localStorage stubs with a map. CRA's resetMocks wipes implementations
// before every test, so they are (re)installed in beforeEach.
let localStorageStore = {};

beforeEach(() => {
  localStorageStore = {};
  window.localStorage.getItem.mockImplementation((key) => localStorageStore[key] ?? null);
  window.localStorage.setItem.mockImplementation((key, value) => { localStorageStore[key] = String(value); });
  window.localStorage.removeItem.mockImplementation((key) => { delete localStorageStore[key]; });
  onAuthStateChanged.mockImplementation((auth, callback) => {
    callback({
      uid: 'test-user-123',
      getIdToken: () => Promise.resolve('mock-token'),
      email: 'test@example.com'
    });
    return jest.fn();
  });
});

// Test component that uses the context
function TestConsumer({ onData }) {
  const context = useBrandSets();
  React.useEffect(() => {
    if (onData) {
      onData(context);
    }
  }, [context, onData]);

  return (
    <div>
      <span data-testid="loading">{context.loading ? 'true' : 'false'}</span>
      <span data-testid="count">{context.brandSets.length}</span>
      <span data-testid="selected">{context.selectedSetId || 'none'}</span>
      <span data-testid="canCreate">{context.canCreateMore ? 'true' : 'false'}</span>
      <button onClick={() => context.selectBrandSet('new-id')}>Select</button>
      <button onClick={() => context.createBrandSet({ name: 'Test' })}>Create</button>
      <button onClick={() => context.deleteBrandSet('set-1')}>Delete</button>
    </div>
  );
}

// Wrapper with all providers
function TestWrapper({ children }) {
  return (
    <AuthProvider>
      <BrandSetProvider>
        {children}
      </BrandSetProvider>
    </AuthProvider>
  );
}

describe('BrandSetContext', () => {
  const mockBrandSets = [
    {
      id: 'set-1',
      name: 'Brand 1',
      color: '#6366f1',
      slots: {},
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
    },
    {
      id: 'set-2',
      name: 'Brand 2',
      color: '#ff0000',
      slots: {},
      createdAt: '2024-01-02T00:00:00.000Z',
      updatedAt: '2024-01-02T00:00:00.000Z',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();

    brandSetService.getBrandSets.mockResolvedValue({
      brandSets: mockBrandSets,
      limits: { current: 2, max: 3, canCreate: true },
    });
    adminService.checkAdminStatus.mockResolvedValue(false);
  });

  describe('Initial state', () => {
    it('should load brand sets on mount', async () => {
      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('count').textContent).toBe('2');
      });

      expect(brandSetService.getBrandSets).toHaveBeenCalled();
    });

    it('should auto-select first brand set', async () => {
      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('selected').textContent).toBe('set-1');
      });
    });
  });

  describe('LocalStorage persistence', () => {
    it('should persist selected brand set to localStorage', async () => {
      const user = userEvent.setup();

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('count').textContent).toBe('2');
      });

      await user.click(screen.getByText('Select'));

      expect(screen.getByTestId('selected').textContent).toBe('new-id');
      expect(localStorage.getItem('sidecar_selected_brand_set_id')).toBe('new-id');
    });

    it('should restore selection from localStorage', async () => {
      localStorage.setItem('sidecar_selected_brand_set_id', 'set-2');

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('selected').textContent).toBe('set-2');
      });
    });

    it('should clear invalid stored selection', async () => {
      localStorage.setItem('sidecar_selected_brand_set_id', 'non-existent');

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      // Should fall back to first set
      await waitFor(() => {
        expect(screen.getByTestId('selected').textContent).toBe('set-1');
      });
    });
  });

  describe('CRUD operations', () => {
    it('should create brand set and auto-select it', async () => {
      const user = userEvent.setup();
      brandSetService.createBrandSet.mockResolvedValue({
        success: true,
        brandSet: { id: 'new-set', name: 'Test' },
      });

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('count').textContent).toBe('2');
      });

      await user.click(screen.getByText('Create'));

      expect(brandSetService.createBrandSet).toHaveBeenCalledWith({ name: 'Test' });
      await waitFor(() => {
        expect(screen.getByTestId('selected').textContent).toBe('new-set');
      });
      expect(localStorage.getItem('sidecar_selected_brand_set_id')).toBe('new-set');
    });

    it('should select the first remaining set after deleting the selected set', async () => {
      const user = userEvent.setup();
      brandSetService.deleteBrandSet.mockResolvedValue({ success: true });

      // Simulate returning fewer sets after deletion
      brandSetService.getBrandSets
        .mockResolvedValueOnce({
          brandSets: mockBrandSets,
          limits: { current: 2, max: 3, canCreate: true },
        })
        .mockResolvedValueOnce({
          brandSets: [mockBrandSets[1]],
          limits: { current: 1, max: 3, canCreate: true },
        });

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('selected').textContent).toBe('set-1');
      });

      await user.click(screen.getByText('Delete'));

      expect(brandSetService.deleteBrandSet).toHaveBeenCalledWith('set-1');
      await waitFor(() => {
        expect(screen.getByTestId('count').textContent).toBe('1');
      });
      await waitFor(() => {
        expect(screen.getByTestId('selected').textContent).toBe('set-2');
      });
      expect(localStorage.getItem('sidecar_selected_brand_set_id')).toBe('set-2');
    });

    it('should clear selection after deleting the only set', async () => {
      const user = userEvent.setup();
      brandSetService.deleteBrandSet.mockResolvedValue({ success: true });
      brandSetService.getBrandSets
        .mockResolvedValueOnce({
          brandSets: [mockBrandSets[0]],
          limits: { current: 1, max: 3, canCreate: true },
        })
        .mockResolvedValueOnce({
          brandSets: [],
          limits: { current: 0, max: 3, canCreate: true },
        });

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('selected').textContent).toBe('set-1');
      });

      await user.click(screen.getByText('Delete'));

      await waitFor(() => {
        expect(screen.getByTestId('count').textContent).toBe('0');
      });
      expect(screen.getByTestId('selected').textContent).toBe('none');
      expect(localStorage.getItem('sidecar_selected_brand_set_id')).toBeNull();
    });
  });

  describe('Limits and permissions', () => {
    it('should reflect canCreateMore from limits', async () => {
      brandSetService.getBrandSets.mockResolvedValue({
        brandSets: mockBrandSets,
        limits: { current: 3, max: 3, canCreate: false },
      });

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('canCreate').textContent).toBe('false');
      });
    });

    it('should allow unlimited creation for admins', async () => {
      adminService.checkAdminStatus.mockResolvedValue(true);
      brandSetService.getBrandSets.mockResolvedValue({
        brandSets: mockBrandSets,
        limits: { current: 3, max: 3, canCreate: false },
      });

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('canCreate').textContent).toBe('true');
      });
    });
  });

  describe('Error handling', () => {
    it('should handle fetch errors gracefully', async () => {
      brandSetService.getBrandSets.mockRejectedValue(new Error('Network error'));

      render(
        <TestWrapper>
          <TestConsumer />
        </TestWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('loading').textContent).toBe('false');
      });

      // Should have empty brand sets
      expect(screen.getByTestId('count').textContent).toBe('0');
    });
  });
});
