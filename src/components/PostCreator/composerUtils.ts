/** A selected network's character limit, as the composer's CharacterCounter reads it. */
export interface ChannelLimitInfo {
  channelType: string;
  name: string;
  maxLength: number;
}

/**
 * The selected network with the smallest character limit, or null if none is selected.
 */
export function getTightestLimit<T extends ChannelLimitInfo>(channelLimits: T[] | null = []): T | null {
  if (!channelLimits || channelLimits.length === 0) return null;
  return channelLimits.reduce((tightest, ch) => (ch.maxLength < tightest.maxLength ? ch : tightest));
}

/**
 * Unique channel types of the selected accounts, in account order.
 */
export function getSelectedNetworks(selectedAccounts: { channelType: string }[] = []): string[] {
  return [...new Set(selectedAccounts.map(acc => acc.channelType))];
}
