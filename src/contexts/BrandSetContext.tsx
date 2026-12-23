import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import brandSetService, { BrandSet, BrandSetInput, BrandSetsResult, BrandSetResult } from '../services/brandSetService';
import adminService from '../services/adminService';

export type BrandSetLimits = BrandSetsResult['limits'];

export type NewBrandSetInput = BrandSetInput & { name: string };

export interface BrandSetContextValue {
  // State
  brandSets: BrandSet[];
  selectedSetId: string | null;
  selectedSet: BrandSet | null;
  limits: BrandSetLimits;
  loading: boolean;
  error: string | null;
  isAdmin: boolean;

  // Actions
  loadBrandSets: () => Promise<void>;
  createBrandSet: (data: NewBrandSetInput) => Promise<BrandSetResult>;
  updateBrandSet: (setId: string, data: BrandSetInput) => Promise<BrandSetResult>;
  deleteBrandSet: (setId: string) => Promise<void>;
  assignAccount: (setId: string, accountId: string, channelType: string) => Promise<BrandSetResult>;
  removeAccount: (setId: string, accountId: string) => Promise<BrandSetResult>;
  selectBrandSet: (setId: string | null) => void;

  // Computed
  hasBrandSets: boolean;
  canCreateMore: boolean;
}

const BrandSetContext = createContext<BrandSetContextValue | null>(null);

// LocalStorage key for persisting selected brand set
const SELECTED_BRAND_SET_KEY = 'sidecar_selected_brand_set_id';

const DEFAULT_LIMITS: BrandSetLimits = { current: 0, max: 1, canCreate: true };

const getErrorMessage = (err: unknown): string | null => (
  typeof err === 'object' && err !== null ? ((err as { message?: string }).message ?? null) : null
);

// Helper to get stored brand set ID
const getStoredBrandSetId = (): string | null => {
  try {
    return localStorage.getItem(SELECTED_BRAND_SET_KEY);
  } catch (error) {
    console.error('Failed to read selected brand set from storage:', error);
    return null;
  }
};

// Helper to store brand set ID
const storeSelectedBrandSetId = (setId: string | null): void => {
  try {
    if (setId) {
      localStorage.setItem(SELECTED_BRAND_SET_KEY, setId);
    } else {
      localStorage.removeItem(SELECTED_BRAND_SET_KEY);
    }
  } catch (error) {
    console.error('Failed to save selected brand set to storage:', error);
  }
};

export const useBrandSets = (): BrandSetContextValue => {
  const context = useContext(BrandSetContext);
  if (!context) {
    throw new Error('useBrandSets must be used within a BrandSetProvider');
  }
  return context;
};

export const BrandSetProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { user } = useAuth();
  const [brandSets, setBrandSets] = useState<BrandSet[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<string | null>(() => getStoredBrandSetId());
  const [limits, setLimits] = useState<BrandSetLimits>({ ...DEFAULT_LIMITS });
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);

  // Check admin status
  useEffect(() => {
    const checkAdmin = async (): Promise<void> => {
      if (!user) {
        setIsAdmin(false);
        return;
      }
      try {
        const adminStatus = await adminService.checkAdminStatus();
        setIsAdmin(adminStatus);
      } catch (err) {
        console.error('Failed to check admin status:', err);
        setIsAdmin(false);
      }
    };
    checkAdmin();
  }, [user?.uid]);

  // Load brand sets
  const loadBrandSets = useCallback(async (): Promise<void> => {
    if (!user) {
      setBrandSets([]);
      // Don't clear selectedSetId or localStorage when user is null
      // This preserves the selection for when user logs back in
      setLimits({ ...DEFAULT_LIMITS });
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const data = await brandSetService.getBrandSets();
      const loadedSets = data.brandSets || [];
      setBrandSets(loadedSets);
      setLimits(data.limits || { ...DEFAULT_LIMITS });

      // Keep the persisted selection if it still exists, otherwise fall back to the
      // first set (or nothing). Read from storage, not state, so a just-deleted
      // selection is never seen as current.
      const storedId = getStoredBrandSetId();
      const storedSetExists = storedId && loadedSets.some(s => s.id === storedId);
      const nextSelectedId = storedSetExists ? storedId : (loadedSets[0]?.id || null);
      setSelectedSetId(nextSelectedId);
      storeSelectedBrandSetId(nextSelectedId);
    } catch (err) {
      console.error('Failed to load brand sets:', err);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Load on mount and when user changes
  useEffect(() => {
    loadBrandSets();
  }, [user?.uid]);

  // Get currently selected brand set
  const selectedSet = brandSets.find(s => s.id === selectedSetId) || null;

  // Create a new brand set
  const createBrandSet = async (data: NewBrandSetInput): Promise<BrandSetResult> => {
    try {
      setError(null);
      const result = await brandSetService.createBrandSet(data);
      await loadBrandSets();
      // Auto-select the new set and persist
      if (result.brandSet?.id) {
        setSelectedSetId(result.brandSet.id);
        storeSelectedBrandSetId(result.brandSet.id);
      }
      return result;
    } catch (err) {
      console.error('Failed to create brand set:', err);
      setError(getErrorMessage(err));
      throw err;
    }
  };

  // Update a brand set
  const updateBrandSet = async (setId: string, data: BrandSetInput): Promise<BrandSetResult> => {
    try {
      setError(null);
      const result = await brandSetService.updateBrandSet(setId, data);
      await loadBrandSets();
      return result;
    } catch (err) {
      console.error('Failed to update brand set:', err);
      setError(getErrorMessage(err));
      throw err;
    }
  };

  // Delete a brand set
  const deleteBrandSet = async (setId: string): Promise<void> => {
    try {
      setError(null);
      await brandSetService.deleteBrandSet(setId);
      // If deleting selected set, clear selection and stored value
      if (setId === selectedSetId) {
        setSelectedSetId(null);
        storeSelectedBrandSetId(null);
      }
      await loadBrandSets();
    } catch (err) {
      console.error('Failed to delete brand set:', err);
      setError(getErrorMessage(err));
      throw err;
    }
  };

  // Assign an account to a brand set slot
  const assignAccount = async (setId: string, accountId: string, channelType: string): Promise<BrandSetResult> => {
    try {
      setError(null);
      const result = await brandSetService.assignAccount(setId, accountId, channelType);
      await loadBrandSets();
      return result;
    } catch (err) {
      console.error('Failed to assign account to brand set:', err);
      setError(getErrorMessage(err));
      throw err;
    }
  };

  // Remove an account from a brand set
  const removeAccount = async (setId: string, accountId: string): Promise<BrandSetResult> => {
    try {
      setError(null);
      const result = await brandSetService.removeAccount(setId, accountId);
      await loadBrandSets();
      return result;
    } catch (err) {
      console.error('Failed to remove account from brand set:', err);
      setError(getErrorMessage(err));
      throw err;
    }
  };

  // Select a brand set
  const selectBrandSet = (setId: string | null): void => {
    setSelectedSetId(setId);
    storeSelectedBrandSetId(setId);
  };

  // Admins can create unlimited brand sets, regular users limited to 1
  const canCreateMore = isAdmin || limits.canCreate;

  const value: BrandSetContextValue = {
    // State
    brandSets,
    selectedSetId,
    selectedSet,
    limits,
    loading,
    error,
    isAdmin,

    // Actions
    loadBrandSets,
    createBrandSet,
    updateBrandSet,
    deleteBrandSet,
    assignAccount,
    removeAccount,
    selectBrandSet,

    // Computed
    hasBrandSets: brandSets.length > 0,
    canCreateMore,
  };

  return (
    <BrandSetContext.Provider value={value}>
      {children}
    </BrandSetContext.Provider>
  );
};
