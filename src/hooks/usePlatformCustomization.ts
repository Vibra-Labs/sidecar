import { useState, useEffect } from 'react';
import type { CHANNEL_TYPES as CHANNEL_TYPES_MAP, ChannelConfig } from '../services/channelApi';
import type { PostData } from './useMediaManager';

/** The account fields the composer hooks read. */
export interface ComposerAccount {
  accountId: string;
  channelType: string;
  [field: string]: unknown;
}

/** Display config the composer needs per channel type. */
export type ComposerChannelConfig = Record<string, Pick<ChannelConfig, 'name' | 'maxLength'>>;

export interface PlatformText {
  text: string;
  isCustomized: boolean;
}

export interface PlatformMedia {
  includeMedia: boolean;
}

export interface ChannelLimit {
  channelType: string;
  name: string;
  maxLength: number;
  isExceeded: boolean;
}

export interface UsePlatformCustomizationParams {
  postData: Pick<PostData, 'text'>;
  selectedAccountIds: Set<string>;
  threadsAccounts: ComposerAccount[];
  CHANNEL_CONFIG: ComposerChannelConfig;
  CHANNEL_TYPES?: Partial<typeof CHANNEL_TYPES_MAP>;
}

export interface UsePlatformCustomizationResult {
  customizationMode: boolean;
  perPlatformText: Record<string, PlatformText>;
  perPlatformMedia: Record<string, PlatformMedia>;
  channelLimits: ChannelLimit[];
  exceededChannels: ChannelLimit[];
  hasExceededChannels: boolean;
  getTextForPlatform: (channelType: string) => string;
  platformIncludesMedia: (channelType: string) => boolean;
  getSelectedAccountsByChannelType: () => Record<string, ComposerAccount[]>;
  handlePerPlatformTextChange: (channelType: string, newText: string) => void;
  syncPlatformFromShared: (channelType: string) => void;
  handleMediaToggle: (channelType: string, includeMedia: boolean) => void;
  toggleCustomizationMode: () => void;
  resetCustomization: () => void;
}

/**
 * Hook for managing per-platform content customization
 */
export function usePlatformCustomization({
  postData,
  selectedAccountIds,
  threadsAccounts,
  CHANNEL_CONFIG,
  CHANNEL_TYPES,
}: UsePlatformCustomizationParams): UsePlatformCustomizationResult {
  const [customizationMode, setCustomizationMode] = useState<boolean>(false);
  const [perPlatformText, setPerPlatformText] = useState<Record<string, PlatformText>>({});
  const [perPlatformMedia, setPerPlatformMedia] = useState<Record<string, PlatformMedia>>({});

  // Get character limits for each selected channel
  const getChannelLimits = (): ChannelLimit[] => {
    const selectedAccounts = threadsAccounts.filter(acc => selectedAccountIds.has(acc.accountId));
    const channelTypes = [...new Set(selectedAccounts.map(acc => acc.channelType))];

    return channelTypes.map(channelType => ({
      channelType,
      name: CHANNEL_CONFIG[channelType]?.name || channelType,
      maxLength: CHANNEL_CONFIG[channelType]?.maxLength || 500,
      isExceeded: postData.text.length > (CHANNEL_CONFIG[channelType]?.maxLength || 500),
    }));
  };

  const channelLimits = getChannelLimits();
  const exceededChannels = channelLimits.filter(ch => ch.isExceeded);
  const hasExceededChannels = exceededChannels.length > 0;

  // Get text for a specific platform (customized or shared)
  const getTextForPlatform = (channelType: string): string => {
    if (customizationMode && perPlatformText[channelType]?.isCustomized) {
      return perPlatformText[channelType].text;
    }
    return postData.text;
  };

  // Check if media is included for a platform
  const platformIncludesMedia = (channelType: string): boolean => {
    // Instagram always requires media
    if (channelType === CHANNEL_TYPES?.INSTAGRAM) {
      return true;
    }
    return perPlatformMedia[channelType]?.includeMedia !== false;
  };

  // Handle per-platform text change
  const handlePerPlatformTextChange = (channelType: string, newText: string): void => {
    setPerPlatformText(prev => ({
      ...prev,
      [channelType]: {
        text: newText,
        isCustomized: true,
      },
    }));
  };

  // Sync platform text from shared
  const syncPlatformFromShared = (channelType: string): void => {
    setPerPlatformText(prev => ({
      ...prev,
      [channelType]: {
        text: postData.text,
        isCustomized: false,
      },
    }));
  };

  // Handle media toggle for a platform
  const handleMediaToggle = (channelType: string, includeMedia: boolean): void => {
    setPerPlatformMedia(prev => ({
      ...prev,
      [channelType]: { includeMedia },
    }));
  };

  // Initialize per-platform text when customization mode is enabled
  const initializePerPlatformText = (): void => {
    const selectedAccounts = threadsAccounts.filter(acc => selectedAccountIds.has(acc.accountId));
    const channelTypes = [...new Set(selectedAccounts.map(acc => acc.channelType))];

    const initial: Record<string, PlatformText> = {};
    channelTypes.forEach(ct => {
      initial[ct] = {
        text: postData.text,
        isCustomized: false,
      };
    });
    setPerPlatformText(initial);
  };

  // Toggle customization mode
  const toggleCustomizationMode = (): void => {
    if (customizationMode) {
      const hasCustomizations = Object.values(perPlatformText).some(p => p.isCustomized);

      if (hasCustomizations) {
        const confirmed = window.confirm(
          'You have customized content for some platforms. Turning off per-platform editing will use the shared text for all platforms.\n\nDiscard your platform-specific edits?'
        );
        if (!confirmed) return;
      }

      setCustomizationMode(false);
      setPerPlatformText({});
      setPerPlatformMedia({});
    } else {
      initializePerPlatformText();
      setCustomizationMode(true);
    }
  };

  // Auto-sync shared text to non-customized platforms
  useEffect(() => {
    if (!customizationMode) return;

    setPerPlatformText(prev => {
      const updated = { ...prev };
      let hasChanges = false;

      Object.keys(updated).forEach(channelType => {
        if (!updated[channelType]?.isCustomized) {
          if (updated[channelType]?.text !== postData.text) {
            updated[channelType] = {
              text: postData.text,
              isCustomized: false,
            };
            hasChanges = true;
          }
        }
      });

      return hasChanges ? updated : prev;
    });
  }, [customizationMode, postData.text]);

  // Get selected accounts grouped by channel type
  const getSelectedAccountsByChannelType = (): Record<string, ComposerAccount[]> => {
    const selectedAccounts = threadsAccounts.filter(acc => selectedAccountIds.has(acc.accountId));
    const byChannelType: Record<string, ComposerAccount[]> = {};
    selectedAccounts.forEach(acc => {
      if (!byChannelType[acc.channelType]) {
        byChannelType[acc.channelType] = [];
      }
      byChannelType[acc.channelType].push(acc);
    });
    return byChannelType;
  };

  // Reset customization state
  const resetCustomization = (): void => {
    setCustomizationMode(false);
    setPerPlatformText({});
    setPerPlatformMedia({});
  };

  return {
    // State
    customizationMode,
    perPlatformText,
    perPlatformMedia,
    channelLimits,
    exceededChannels,
    hasExceededChannels,

    // Helpers
    getTextForPlatform,
    platformIncludesMedia,
    getSelectedAccountsByChannelType,

    // Handlers
    handlePerPlatformTextChange,
    syncPlatformFromShared,
    handleMediaToggle,
    toggleCustomizationMode,
    resetCustomization,
  };
}
