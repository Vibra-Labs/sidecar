import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  signInWithPopup,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  signInAnonymously,
  GoogleAuthProvider,
  signInWithCredential,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  linkWithCredential,
  linkWithPopup,
  EmailAuthProvider,
  updateProfile,
  User,
  ActionCodeSettings,
} from 'firebase/auth';
import { auth, googleProvider, db } from '../firebase';
import { doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';
import analyticsService from '../services/analyticsService';
import { isDevelopmentEnvironment } from '../utils/environment';

/** The avatar picked at email signup. */
export interface AvatarSelection {
  id?: string;
  color?: string;
  emoji?: string;
}

/** The users/{uid} Firestore document, as far as the app reads it. */
export interface UserProfile {
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  visitCount?: number;
  introTutorialComplete?: boolean;
  introTutorialSkipped?: boolean;
  planSelectionComplete?: boolean;
  selectedPlan?: string | null;
  emailNotificationsAsked?: boolean;
  [field: string]: unknown;
}

/** The response the Google Identity Services button hands back. */
export interface GoogleCredentialResponse {
  credential?: string;
}

export interface AuthContextValue {
  currentUser: User | null;
  user: User | null;
  userProfile: UserProfile | null;
  signInWithGoogle: () => Promise<User | undefined>;
  signInWithGoogleCredential: (credentialResponse: GoogleCredentialResponse) => Promise<User>;
  logout: () => Promise<void>;
  updateTutorialStatus: (status: string) => Promise<void>;
  updatePlanSelection: (plan: string) => Promise<void>;
  loading: boolean;
  error: string | null;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName?: string | null,
    avatar?: AvatarSelection | null
  ) => Promise<User>;
  signInWithEmail: (email: string, password: string) => Promise<User>;
  resendVerificationEmail: () => Promise<boolean>;
  resetPassword: (email: string) => Promise<boolean>;
  linkEmailCredential: (email: string, password: string) => Promise<boolean>;
  linkGoogleAccount: () => Promise<boolean>;
  refreshUser: () => Promise<boolean>;
  emailVerified: boolean;
  isEmailPasswordUser: boolean;
  isGoogleUser: boolean;
  linkedProviders: string[];
}

interface ErrorLike {
  message?: string;
  code?: string;
}

type CodedError = Error & { code?: string };

const asErrorLike = (error: unknown): ErrorLike => (
  typeof error === 'object' && error !== null ? (error as ErrorLike) : {}
);

// Copy the user into a new object so React sees a change, keeping the prototype
// so methods like reload() and getIdToken() still work on the copy.
const copyUser = (user: User): User => (
  Object.assign(Object.create(Object.getPrototypeOf(user)) as User, user)
);

// Security: Sanitize hex color to prevent XSS injection
const sanitizeColor = (color: unknown): string => {
  if (!color || typeof color !== 'string') return '7c3aed'; // default purple
  // Remove # prefix and validate hex format
  const cleaned = color.replace(/^#/, '');
  // Only allow valid hex color (3 or 6 characters)
  if (/^[0-9A-Fa-f]{3}$|^[0-9A-Fa-f]{6}$/.test(cleaned)) {
    return cleaned;
  }
  return '7c3aed'; // default fallback
};

// Security: Sanitize display name to prevent XSS
const sanitizeDisplayName = (name: unknown): string | null => {
  if (!name || typeof name !== 'string') return null;
  // Remove HTML tags and limit length
  const sanitized = name
    .replace(/<[^>]*>/g, '') // Remove HTML tags
    .replace(/[<>"'&]/g, '') // Remove potentially dangerous characters
    .trim()
    .slice(0, 100); // Enforce max length
  return sanitized || null;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Derived auth state helpers
  const isEmailPasswordUser = currentUser?.providerData?.some(
    p => p.providerId === 'password'
  ) || false;
  const isGoogleUser = currentUser?.providerData?.some(
    p => p.providerId === 'google.com'
  ) || false;
  // Google users are pre-verified by Google, email users need to verify
  const emailVerified = currentUser ? (isGoogleUser || currentUser.emailVerified) : false;
  const linkedProviders = currentUser?.providerData?.map(p => p.providerId) || [];


  const checkIsAdmin = async (userId: string): Promise<boolean> => {
    try {
      const userRef = doc(db, 'users', userId);
      const userSnap = await getDoc(userRef);
      return userSnap.exists() && userSnap.data()?.isAdmin === true;
    } catch (error) {
      console.error('Failed to check admin status:', error);
      return false;
    }
  };

  const createUserProfile = async (user: User): Promise<UserProfile | null> => {
    if (!user) return null;

    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);

    let profileData: UserProfile;
    if (!userSnap.exists()) {
      // Create new user document
      profileData = {
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        createdAt: new Date(),
        lastLoginAt: new Date(),
        visitCount: 1,
        introTutorialComplete: false,
        introTutorialSkipped: false,
        introTutorialCompletedAt: null,
        planSelectionComplete: false,
        selectedPlan: null,
        // Email notification preferences - null means user hasn't been asked yet
        emailNotificationsAsked: false,
        notificationPreferences: null,
      };
      await setDoc(userRef, profileData);

      // Track Google Ads sign-up conversion for new users
      analyticsService.trackGoogleAdsSignup('google');
      analyticsService.trackFunnelSignup('5_signup_completed', {
        userId: user.uid,
        method: 'google',
        timestamp: new Date().toISOString()
      });
    } else {
      // Update existing user with latest info and increment visit count
      const existingData = userSnap.data() as UserProfile;
      const currentVisitCount = existingData.visitCount || 0;

      await setDoc(userRef, {
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        lastLoginAt: new Date(),
        visitCount: currentVisitCount + 1,
      }, { merge: true });

      profileData = { ...existingData, visitCount: currentVisitCount + 1 };
    }

    setUserProfile(profileData);
    return profileData;
  };

  // Create user profile with custom displayName and avatar (for email signup)
  const createUserProfileWithAvatar = async (
    user: User,
    displayName: string | null,
    avatar: AvatarSelection | null
  ): Promise<UserProfile | null> => {
    if (!user) return null;

    const userRef = doc(db, 'users', user.uid);

    // Sanitize inputs to prevent XSS
    const safeDisplayName = sanitizeDisplayName(displayName);
    const safeColor = avatar ? sanitizeColor(avatar.color) : null;

    // Generate avatar URL using ui-avatars service
    const avatarUrl = safeColor
      ? `https://ui-avatars.com/api/?name=${encodeURIComponent(safeDisplayName || 'User')}&background=${safeColor}&color=fff&bold=true&size=128`
      : null;

    const profileData: UserProfile = {
      email: user.email,
      displayName: safeDisplayName,
      photoURL: avatarUrl,
      avatarConfig: avatar ? { id: avatar.id, color: safeColor, emoji: avatar.emoji } : null,
      createdAt: new Date(),
      lastLoginAt: new Date(),
      visitCount: 1,
      introTutorialComplete: false,
      introTutorialSkipped: false,
      introTutorialCompletedAt: null,
      planSelectionComplete: false,
      selectedPlan: null,
      emailNotificationsAsked: false,
      notificationPreferences: null,
      authProvider: 'email',
    };

    await setDoc(userRef, profileData);

    // Track Google Ads sign-up conversion for new users
    analyticsService.trackGoogleAdsSignup('email');

    setUserProfile(profileData);
    return profileData;
  };

  const updateTutorialStatus = async (status: string): Promise<void> => {
    if (!currentUser) return;

    const userRef = doc(db, 'users', currentUser.uid);
    const updates = {
      introTutorialComplete: status === 'complete',
      introTutorialSkipped: status === 'skipped',
      ...(status === 'complete' && { introTutorialCompletedAt: new Date() }),
    };

    await updateDoc(userRef, updates);
    setUserProfile(prev => ({ ...prev, ...updates }));
  };

  const updatePlanSelection = async (plan: string): Promise<void> => {
    if (!currentUser) return;

    const userRef = doc(db, 'users', currentUser.uid);
    const updates = {
      planSelectionComplete: true,
      selectedPlan: plan,
      planSelectedAt: new Date(),
    };

    await updateDoc(userRef, updates);
    setUserProfile(prev => ({ ...prev, ...updates }));
  };

  const signInWithGoogle = async (): Promise<User | undefined> => {
    try {
      setError(null);

      // Store the current URL to return to after authentication
      sessionStorage.setItem('preAuthUrl', window.location.pathname);

      // For mobile devices, use popup window approach
      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

      if (isMobile) {
        try {
          // Try popup first (recommended by Firebase for Safari)
          const result = await signInWithPopup(auth, googleProvider);

          // Check if on dev environment and user is admin
          if (isDevelopmentEnvironment()) {
            const isAdmin = await checkIsAdmin(result.user.uid);
            if (!isAdmin) {
              await signOut(auth);
              throw new Error('Access denied: Dev environment is restricted to admin users only');
            }
          }

          await createUserProfile(result.user);
          return result.user;
        } catch (popupError) {
          console.error('Popup sign-in failed, falling back to redirect:', popupError);
          // Fallback to redirect flow
          try { sessionStorage.setItem('authRedirectResolving', 'true'); } catch (storageError) { console.error('Failed to save redirect flag:', storageError); }
          window.location.assign('/auth/callback?start=1');
          return;
        }
      }

      // Desktop: try regular popup
      let result;
      try {
        result = await signInWithPopup(auth, googleProvider);
      } catch (error) {
        const { code } = asErrorLike(error);
        if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
          // Fallback to redirect flow if popup is blocked
          try { sessionStorage.setItem('authRedirectResolving', 'true'); } catch (storageError) { console.error('Failed to save redirect flag:', storageError); }
          window.location.assign('/auth/callback?start=1');
          return;
        }
        throw error;
      }

      // Check if on dev environment and user is admin
      if (isDevelopmentEnvironment()) {
        const isAdmin = await checkIsAdmin(result.user.uid);
        if (!isAdmin) {
          await signOut(auth);
          throw new Error('Access denied: Dev environment is restricted to admin users only');
        }
      }

      await createUserProfile(result.user);
      return result.user;
    } catch (error) {
      setError(`Sign-in failed: ${asErrorLike(error).message}`);
      throw error;
    }
  };

  const signInWithGoogleCredential = async (credentialResponse: GoogleCredentialResponse): Promise<User> => {
    try {
      setError(null);

      // Create a Google credential from the ID token
      const credential = GoogleAuthProvider.credential(credentialResponse.credential);

      // Sign in with the credential
      const result = await signInWithCredential(auth, credential);

      // Check if on dev environment and user is admin
      if (isDevelopmentEnvironment()) {
        const isAdmin = await checkIsAdmin(result.user.uid);
        if (!isAdmin) {
          await signOut(auth);
          throw new Error('Access denied: Dev environment is restricted to admin users only');
        }
      }

      // Create or update user profile
      await createUserProfile(result.user);

      return result.user;
    } catch (error) {
      setError(`Sign-in failed: ${asErrorLike(error).message}`);
      throw error;
    }
  };

  const logout = async (): Promise<void> => {
    try {
      setError(null);
      await signOut(auth);
    } catch (error) {
      setError(asErrorLike(error).message ?? null);
      throw error;
    }
  };

  // Verification links return the user to the app after they click them
  const getVerificationActionCodeSettings = (): ActionCodeSettings => ({
    url: `${window.location.origin}/app/welcome`,
    handleCodeInApp: false,
  });

  // Email/Password Authentication Methods
  const signUpWithEmail = async (
    email: string,
    password: string,
    displayName: string | null = null,
    avatar: AvatarSelection | null = null
  ): Promise<User> => {
    try {
      setError(null);

      // Create the user account
      const result = await createUserWithEmailAndPassword(auth, email, password);

      // Check if on dev environment and user is admin
      if (isDevelopmentEnvironment()) {
        const isAdmin = await checkIsAdmin(result.user.uid);
        if (!isAdmin) {
          await signOut(auth);
          throw new Error('Access denied: Dev environment is restricted to admin users only');
        }
      }

      // Update the Firebase Auth profile with displayName and avatar
      if (displayName || avatar) {
        const safeDisplayName = sanitizeDisplayName(displayName);
        const safeColor = avatar ? sanitizeColor(avatar.color) : null;
        await updateProfile(result.user, {
          displayName: safeDisplayName,
          // Store avatar info as a data URL or use a placeholder service
          photoURL: safeColor ? `https://ui-avatars.com/api/?name=${encodeURIComponent(safeDisplayName || 'User')}&background=${safeColor}&color=fff&bold=true` : null,
        });
      }

      // Send verification email
      await sendEmailVerification(result.user, getVerificationActionCodeSettings());

      // Create user profile with displayName and avatar
      await createUserProfileWithAvatar(result.user, displayName, avatar);

      // Track signup
      analyticsService.trackFunnelSignup('5_signup_completed', {
        userId: result.user.uid,
        method: 'email',
        timestamp: new Date().toISOString()
      });

      return result.user;
    } catch (error) {
      setError(`Sign-up failed: ${asErrorLike(error).message}`);
      throw error;
    }
  };

  const signInWithEmail = async (email: string, password: string): Promise<User> => {
    try {
      setError(null);

      const result = await signInWithEmailAndPassword(auth, email, password);

      // Check if on dev environment and user is admin
      if (isDevelopmentEnvironment()) {
        const isAdmin = await checkIsAdmin(result.user.uid);
        if (!isAdmin) {
          await signOut(auth);
          throw new Error('Access denied: Dev environment is restricted to admin users only');
        }
      }

      // Update user profile
      await createUserProfile(result.user);

      return result.user;
    } catch (error) {
      setError(`Sign-in failed: ${asErrorLike(error).message}`);
      throw error;
    }
  };

  const resendVerificationEmail = async (): Promise<boolean> => {
    try {
      setError(null);
      if (!currentUser) {
        throw new Error('No user signed in');
      }
      // Act on Firebase's live user; currentUser is a stored copy
      await sendEmailVerification(auth.currentUser ?? currentUser, getVerificationActionCodeSettings());
      return true;
    } catch (error) {
      const { code, message } = asErrorLike(error);
      console.error('Resend verification email error:', code, message);
      setError(`Failed to send verification email: ${message}`);
      // Preserve the error code for proper sanitization
      const enhancedError: CodedError = new Error(message);
      enhancedError.code = code;
      throw enhancedError;
    }
  };

  const resetPassword = async (email: string): Promise<boolean> => {
    try {
      setError(null);
      await sendPasswordResetEmail(auth, email);
      return true;
    } catch (error) {
      setError(`Password reset failed: ${asErrorLike(error).message}`);
      throw error;
    }
  };

  // Reload the live Firebase user (not the copy held in state) and store a fresh copy
  const reloadAndStoreUser = async (user: User): Promise<User> => {
    const liveUser = auth.currentUser ?? user;
    await liveUser.reload();
    setCurrentUser(copyUser(liveUser));
    return liveUser;
  };

  const linkEmailCredential = async (email: string, password: string): Promise<boolean> => {
    try {
      setError(null);
      if (!currentUser) {
        throw new Error('No user signed in');
      }

      const credential = EmailAuthProvider.credential(email, password);
      await linkWithCredential(auth.currentUser ?? currentUser, credential);

      // Refresh the user to get updated provider data
      await reloadAndStoreUser(currentUser);

      return true;
    } catch (error) {
      setError(`Failed to link email: ${asErrorLike(error).message}`);
      throw error;
    }
  };

  const linkGoogleAccount = async (): Promise<boolean> => {
    try {
      setError(null);
      if (!currentUser) {
        throw new Error('No user signed in');
      }

      await linkWithPopup(auth.currentUser ?? currentUser, googleProvider);

      // Refresh the user to get updated provider data
      await reloadAndStoreUser(currentUser);

      return true;
    } catch (error) {
      setError(`Failed to link Google: ${asErrorLike(error).message}`);
      throw error;
    }
  };

  const refreshUser = async (): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      const liveUser = await reloadAndStoreUser(currentUser);
      return liveUser.emailVerified || false;
    } catch (error) {
      console.error('Failed to refresh user:', error);
      return false;
    }
  };

  useEffect(() => {
    let anonymousAttempted = false;
    const enableAnon = String(process.env.REACT_APP_ENABLE_ANON_AUTH ?? 'false').toLowerCase() === 'true';

    // Clear any lingering session storage that might cause routing issues
    sessionStorage.removeItem('authAttemptStarted');
    sessionStorage.removeItem('authStartTime');

    const unsubscribe = onAuthStateChanged(auth, async (user: User | null) => {

      if (!user && enableAnon && !anonymousAttempted) {
        anonymousAttempted = true;
        try {
          await signInAnonymously(auth);
          return; // onAuthStateChanged will fire again
        } catch (e) {
          console.error('Anonymous auth failed:', e);
          // Surface error but continue rendering login UI
          setError(asErrorLike(e).message || 'Anonymous auth failed');
        }
      }

      // Create/update user profile when user signs in
      if (user && !user.isAnonymous) {
        try {
          await createUserProfile(user);
        } catch (e) {
          console.error('Failed to create/update user profile:', e);
        }
      } else {
        // Clear user profile on logout
        setUserProfile(null);
      }

      setCurrentUser(user);
      setLoading(false);

      // Set analytics user ID for tracking across sessions
      if (user && !user.isAnonymous) {
        analyticsService.setUserId(user.uid);
        // Login and signup events fire from the login page on the real action,
        // not here: this callback also runs on every page refresh.

        // Auto-navigate to dashboard after successful authentication
        const currentPath = window.location.pathname;

        // Redirect authenticated users away from public pages to dashboard
        const publicPaths = ['/login', '/', '/landing'];
        const isOnPublicPage = publicPaths.includes(currentPath);

        if (isOnPublicPage) {
          sessionStorage.removeItem('preAuthUrl');

          // Use a small delay to ensure the auth state is fully set
          setTimeout(() => {
            window.location.assign('/app/dashboard');
          }, 100);
        }
      }
    });

    // Check for redirect result (wrapped in try-catch for test environments)
    try {
      const redirectPromise = getRedirectResult(auth);
      if (redirectPromise && typeof redirectPromise.then === 'function') {
        redirectPromise.then((result) => {
          if (result?.user) {
            try {
              sessionStorage.setItem('redirectLoginSuccess', 'true');
              sessionStorage.setItem('justCompletedOAuth', 'true');
            } catch (e) {
              console.error('Failed to save redirect login flags:', e);
            }
          }
        }).catch((error: unknown) => {
          const { code, message } = asErrorLike(error);
          // Don't set global error for "no auth event" which is common
          if (code !== 'auth/no-auth-event') {
            console.error('Redirect auth error:', error);
            setError(message ?? null);
          }
        });
      }
    } catch (e) {
      // Ignore errors in test environment where getRedirectResult may not be available
      console.debug('getRedirectResult not available:', asErrorLike(e).message);
    }

    // Add a delayed check for mobile auth issues
    const delayedAuthCheck = setTimeout(() => {
      if (auth.currentUser && !currentUser) {
        setCurrentUser(auth.currentUser);
      }
    }, 2000);

    return () => {
      unsubscribe();
      clearTimeout(delayedAuthCheck);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value: AuthContextValue = {
    currentUser,
    user: currentUser, // Add alias for compatibility
    userProfile,
    signInWithGoogle,
    signInWithGoogleCredential,
    logout,
    updateTutorialStatus,
    updatePlanSelection,
    loading,
    error,
    // Email/Password auth
    signUpWithEmail,
    signInWithEmail,
    resendVerificationEmail,
    resetPassword,
    linkEmailCredential,
    linkGoogleAccount,
    refreshUser,
    // Auth state helpers
    emailVerified,
    isEmailPasswordUser,
    isGoogleUser,
    linkedProviders,
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
