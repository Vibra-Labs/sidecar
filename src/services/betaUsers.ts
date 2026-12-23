import { getFirestore, doc, getDoc } from 'firebase/firestore';

const db = getFirestore();

/**
 * Check if a user ID is a beta user
 * @param userId - The user's ID (email or UID)
 */
export const isBetaUser = async (userId: string | null | undefined): Promise<boolean> => {
  try {
    if (!userId) return false;

    // Check if user exists in betaUsers collection
    const userDoc = doc(db, 'betaUsers', userId);
    const docSnap = await getDoc(userDoc);

    return docSnap.exists();
  } catch (error) {
    console.error('Error checking beta user:', error);
    return false;
  }
};

/**
 * Check if an email address is authorized for beta access.
 * Beta access is disabled, so everyone may sign up. This only controls
 * LOGIN access, not premium features. Callers still pass the email.
 */
export const checkBetaAccess = async (_email?: string | null): Promise<{ hasAccess: boolean }> => {
  return { hasAccess: true };
};

/**
 * Check if a user should get automatic premium access (for special beta users)
 * This is separate from login access - used for granting premium features
 */
export const checkBetaPremiumAccess = async (email: string | null | undefined): Promise<boolean> => {
  try {
    if (!email) return false;

    // Check if user exists in betaUsers collection with premium flag
    const userDoc = doc(db, 'betaUsers', email);
    const docSnap = await getDoc(userDoc);

    if (!docSnap.exists()) {
      return false;
    }

    // Only grant premium if explicitly marked as premiumAccess
    const userData = docSnap.data();
    return userData.premiumAccess === true;

  } catch (error) {
    console.error('Error checking beta premium access:', error);
    return false; // Fail secure - no premium on error
  }
};
