import React from 'react';
import { UnifiedBrandAccountSwitcher } from './UnifiedBrandAccountSwitcher';

export interface BrandSelectorProps {
  onCreateBrand?: () => void;
  onAddAccount?: () => void;
  /** Accepted for compatibility; the unified switcher always shows accounts. */
  showAccountFilter?: boolean;
}

/**
 * BrandSelector - Unified brand and account selection
 *
 * Uses a two-column popover design:
 * - Left column: Brand Sets
 * - Right column: Accounts within the selected/hovered brand
 *
 * This provides a clearer hierarchical interface than separate dropdowns.
 */
export function BrandSelector({ onCreateBrand, onAddAccount }: BrandSelectorProps): JSX.Element {
  return (
    <UnifiedBrandAccountSwitcher onCreateBrand={onCreateBrand} onAddAccount={onAddAccount} />
  );
}

export default BrandSelector;
