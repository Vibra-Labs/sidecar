import referralService from '../services/referralService';

// Pending referral code from a `?ref=CODE` link. Kept in sessionStorage so it survives
// moving between landing, login and signup, and the Google sign-in popup.
export const REFERRAL_STORAGE_KEY = 'pending_referral_code';
const MAX_CODE_LENGTH = 64;

/** The parts of a Firebase user this module reads. */
export interface UserWithMetadata {
  metadata?: {
    creationTime?: string;
    lastSignInTime?: string;
  };
}

/** Store the `ref` query param (if any) as the pending referral code. */
export const captureReferralCode = (search: string): void => {
  const code = new URLSearchParams(search).get('ref')?.trim();
  if (!code || code.length > MAX_CODE_LENGTH) return;
  try {
    sessionStorage.setItem(REFERRAL_STORAGE_KEY, code);
  } catch (error) {
    console.error('Failed to store referral code:', error);
  }
};

const readPendingCode = (): string | null => {
  try {
    return sessionStorage.getItem(REFERRAL_STORAGE_KEY);
  } catch (error) {
    console.error('Failed to read referral code:', error);
    return null;
  }
};

const clearPendingCode = (): void => {
  try {
    sessionStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch (error) {
    console.error('Failed to clear referral code:', error);
  }
};

/**
 * Apply the pending referral code to the just-created (signed-in) account, once.
 * Never throws: a bad or self-referral code must not break signup.
 */
export const applyPendingReferral = async (): Promise<void> => {
  const code = readPendingCode();
  if (!code) return;
  try {
    await referralService.applyCode(code);
  } catch (error) {
    console.error('Failed to apply referral code:', error);
  } finally {
    clearPendingCode();
  }
};

/** True when this sign-in created the account (first sign-in for this Firebase user). */
export const isNewlyCreatedUser = (user: UserWithMetadata | null | undefined): boolean =>
  Boolean(user?.metadata?.creationTime) && user?.metadata?.creationTime === user?.metadata?.lastSignInTime;
