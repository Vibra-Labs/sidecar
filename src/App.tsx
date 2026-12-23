import React, { Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { MantineProvider, AppShell, Group, Text, Burger } from '@mantine/core';
import type { ButtonProps, CSSVariablesResolver, MantineColorsTuple, MantineTheme, MantineThemeOverride } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { Notifications } from '@mantine/notifications';
import { GoogleOAuthProvider } from '@react-oauth/google';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import '@mantine/charts/styles.css';
import '@mantine/dates/styles.css';
import './theme/sidecar.css';

import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { AuthProvider } from './contexts/AuthContext';
import { BillingProvider } from './contexts/BillingContext';
import { AccountProvider } from './contexts/AccountContext';
import { BrandSetProvider } from './contexts/BrandSetContext';
import { ImpersonationProvider } from './contexts/ImpersonationContext';
import { CelebrationProvider } from './contexts/CelebrationContext';
import { colors, getThemeColors } from './theme/colors';
import type { ColorScale, ColorScheme } from './theme/colors';
import Sidebar from './components/Sidebar';
import AppRouteFallback from './components/AppRouteFallback';
import { legacyRedirectRoutes } from './components/LegacyRedirects';
import PrivateRoute from './components/PrivateRoute';
import LoadingFallback from './components/LoadingFallback';
import ErrorBoundary from './components/ErrorBoundary';
import MobileLoginHandler from './components/MobileLoginHandler';
import FloatingHelpButton from './components/FloatingHelpButton';
import ImpersonationBanner from './components/ImpersonationBanner';
import VerifyEmailBanner from './components/VerifyEmailBanner';
import DevEnvironmentBanner from './components/DevEnvironmentBanner';
import useKeyboardShortcuts from './hooks/useKeyboardShortcuts';
import KeyboardShortcutsModal from './components/KeyboardShortcutsModal';
import CommandPalette from './components/CommandPalette';
import EmailPreferenceModal from './components/EmailPreferenceModal';

// Lazy load components for better performance
const Dashboard = React.lazy(() => import('./pages/Dashboard'));
const Analytics = React.lazy(() => import('./pages/Analytics'));
const Analysis = React.lazy(() => import('./pages/Analysis'));
const AllAnalyses = React.lazy(() => import('./pages/AllAnalyses'));
const Queue = React.lazy(() => import('./pages/Queue'));
const Settings = React.lazy(() => import('./pages/Settings'));
const Upgrade = React.lazy(() => import('./pages/Upgrade'));
const PlanSelection = React.lazy(() => import('./pages/PlanSelection'));
const Welcome = React.lazy(() => import('./pages/Welcome'));
const Landing = React.lazy(() => import('./pages/Landing'));
const LoginSignupPage = React.lazy(() => import('./pages/LoginSignupPage'));
const EmailVerificationPending = React.lazy(() => import('./pages/EmailVerificationPending'));
const ForgotPassword = React.lazy(() => import('./pages/ForgotPassword'));
const PrivacyPolicy = React.lazy(() => import('./pages/PrivacyPolicy'));
const Terms = React.lazy(() => import('./pages/Terms'));
const DataDeletion = React.lazy(() => import('./pages/DataDeletion'));
const AdminDashboard = React.lazy(() => import('./pages/AdminDashboard'));
const AuthCallback = React.lazy(() => import('./pages/AuthCallback'));
const AuthPopupCallback = React.lazy(() => import('./pages/AuthPopupCallback'));
const InstagramCallback = React.lazy(() => import('./pages/InstagramCallback'));
const BlogTips = React.lazy(() => import('./pages/BlogTips'));
const HashtagsThreadsArticle = React.lazy(() => import('./pages/HashtagsThreadsArticle'));
const SocialMedia2026Article = React.lazy(() => import('./pages/SocialMedia2026Article'));
const BestTimesToPostInstagramArticle = React.lazy(() => import('./pages/BestTimesToPostInstagramArticle'));
const BestTimesToPostThreadsArticle = React.lazy(() => import('./pages/BestTimesToPostThreadsArticle'));
const PostToThreadsBlueskyMastodonArticle = React.lazy(() => import('./pages/PostToThreadsBlueskyMastodonArticle'));
const ScheduleThreadsPostsArticle = React.lazy(() => import('./pages/ScheduleThreadsPostsArticle'));
const Blog = React.lazy(() => import('./pages/Blog'));
const FreeTools = React.lazy(() => import('./pages/FreeTools'));
const HelpCenter = React.lazy(() => import('./pages/HelpCenter'));
const Referrals = React.lazy(() => import('./pages/Referrals'));
const LinkInBio = React.lazy(() => import('./pages/LinkInBio'));
const PublicLinkInBio = React.lazy(() => import('./pages/PublicLinkInBio'));

const FONT_STACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI Variable Text', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// Warm grays from the Sidecar design system (light mode borders, hovers, muted text)
const WARM_GRAY: MantineColorsTuple = ['#f8f7f4', '#f2f0ec', '#e8e4de', '#d9d3cc', '#bdb5ac', '#878079', '#5c5650', '#45403b', '#2e2925', '#1c1917'];

// Mantine's dark scale: [0] is text, [4] borders, [6] inputs, [7] body
const WARM_DARK: MantineColorsTuple = ['#f5f2ee', '#d9d3cc', '#aca49b', '#8a8279', '#71695f', '#3a342f', '#2e2925', '#1a1715', '#12100e', '#0c0b0a'];

// Mantine wants exactly ten shades; every ColorScale has ten
const toColorsTuple = (scale: ColorScale): MantineColorsTuple => Object.values(scale) as unknown as MantineColorsTuple;

// colorScheme is kept on the theme for code that reads theme.colorScheme (utils/celebrations)
type SidecarTheme = MantineThemeOverride & { colorScheme: ColorScheme };

const createTheme = (colorScheme: ColorScheme): SidecarTheme => {
  const themeColors = getThemeColors(colorScheme);

  return {
    colorScheme,
    // The key stays "violet" so existing color="violet" props pick up the new orange
    primaryColor: 'violet',
    primaryShade: { light: 6, dark: 4 },
    autoContrast: true,
    colors: {
      violet: toColorsTuple(colors.primary),
      brand: toColorsTuple(colors.brand),
      dark: WARM_DARK,
      gray: WARM_GRAY,
      green: toColorsTuple(colors.success),
      red: toColorsTuple(colors.error),
      blue: toColorsTuple(colors.info),
      orange: toColorsTuple(colors.warning)
    },
    fontFamily: FONT_STACK,
    headings: { fontFamily: FONT_STACK, fontWeight: '650' },
    defaultRadius: 'md',
    radius: { xs: '4px', sm: '6px', md: '10px', lg: '16px', xl: '24px' },
    shadows: themeColors.shadow,
    // Keep semantic colors stable so `c="white"` is always white
    white: '#ffffff',
    black: '#1c1917',
    components: {
      Card: {
        defaultProps: { radius: 'lg' },
        styles: () => ({
          root: {
            backgroundColor: 'var(--surface)',
            color: 'var(--ink)',
            border: colorScheme === 'dark' ? '1px solid var(--line)' : '1px solid transparent',
            boxShadow: colorScheme === 'dark' ? 'none' : 'var(--shadow-sm)',
          },
        }),
      },
      Paper: {
        styles: () => ({
          root: { backgroundColor: 'var(--surface)', color: 'var(--ink)' },
        }),
      },
      Title: {
        styles: () => ({
          root: { color: 'var(--ink)', letterSpacing: '-0.02em' },
        }),
      },
      Text: {
        styles: () => ({
          root: { color: 'var(--ink)' },
        }),
      },
      Button: {
        styles: () => ({
          root: { fontWeight: 550 },
        }),
        // Mantine only auto-contrasts when a color prop is set; default buttons use the primary color,
        // whose dark-mode shade is light orange and needs dark text
        vars: (theme: MantineTheme, props: ButtonProps) => {
          const isDefaultFilled = !props.color && (props.variant || 'filled') === 'filled';
          return { root: isDefaultFilled ? { '--button-color': 'var(--mantine-primary-color-contrast)' } : {} };
        },
      },
      Table: {
        styles: () => ({
          root: { backgroundColor: 'var(--surface)' },
          thead: { backgroundColor: 'var(--surface-sunken)' },
          tbody: {
            '& tr': {
              backgroundColor: 'var(--surface)',
              '&:hover': { backgroundColor: 'var(--surface-sunken)' },
            },
          },
        }),
      },
    },
    other: {
      themeColors
    }
  };
};

const ProtectedApp = (): JSX.Element => {
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);
  const [opened, { toggle }] = useDisclosure();
  const [commandPaletteOpened, { open: openCommandPalette, close: closeCommandPalette }] = useDisclosure(false);
  const [helpModalOpened, { open: openHelpModal, close: closeHelpModal }] = useDisclosure(false);

  // Initialize keyboard shortcuts
  const { isMac } = useKeyboardShortcuts({
    onOpenCommandPalette: openCommandPalette,
    onOpenHelpModal: openHelpModal,
  });

  // Pages (like the dashboard search button) open the palette with this event
  React.useEffect(() => {
    window.addEventListener('sidecar:open-command-palette', openCommandPalette);
    return () => window.removeEventListener('sidecar:open-command-palette', openCommandPalette);
  }, [openCommandPalette]);

  // Prevent body scroll when mobile sidebar is open
  React.useEffect(() => {
    if (opened && window.innerWidth < 768) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }

    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [opened]);

  return (
    <>
      {/* Skip to main content link for screen readers */}
      <a
        href="#main-content"
        style={{
          position: 'absolute',
          left: '-9999px',
          zIndex: 999,
          padding: '1rem',
          backgroundColor: themeColors.background.card,
          color: themeColors.text.primary,
          textDecoration: 'none',
          borderRadius: '4px',
        }}
        onFocus={(e: React.FocusEvent<HTMLAnchorElement>) => {
          e.target.style.left = '1rem';
          e.target.style.top = '1rem';
        }}
        onBlur={(e: React.FocusEvent<HTMLAnchorElement>) => {
          e.target.style.left = '-9999px';
        }}
      >
        Skip to main content
      </a>

      <AppShell
        navbar={{
          width: 240,
          breakpoint: 'sm',
          collapsed: { mobile: !opened },
        }}
        header={{ height: { base: 60, sm: 0 } }}
        padding={{ base: 'md', sm: 'xl' }}
        styles={{
          main: {
            backgroundColor: themeColors.background.primary,
            color: themeColors.text.primary,
            minHeight: '100vh',
          },
          // Header and sidebar share the page background; a thin line separates them
          header: {
            backgroundColor: 'var(--bg)',
            borderBottom: `1px solid ${themeColors.border.primary}`,
          },
          navbar: {
            backgroundColor: 'var(--bg)',
            borderRight: `1px solid ${themeColors.border.primary}`,
            height: '100vh',
            overflowY: 'auto',
          },
        }}
      >
      <AppShell.Header p="md" hiddenFrom="sm">
        <Group justify="space-between" h="100%">
          <Group>
            <Burger opened={opened} onClick={toggle} size="sm" color={themeColors.text.primary} />
            <Group gap={8}>
              <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 6, background: 'var(--brand)', display: 'inline-block' }} />
              <Text fw={650} c={themeColors.text.primary}>
                Sidecar
              </Text>
            </Group>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar>
        <Sidebar toggle={toggle} />
      </AppShell.Navbar>

      <AppShell.Main id="main-content">
        <ErrorBoundary level="page">
          <Suspense fallback={<LoadingFallback message="Loading page..." />}>
            <Routes>
              <Route index element={<Dashboard />} />
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="queue" element={<Queue />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="analytics/all-analyses" element={<AllAnalyses />} />
              <Route path="analysis/:analysisId" element={<Analysis />} />
              <Route path="settings" element={<Settings />} />
              <Route path="upgrade" element={<Upgrade />} />
              <Route path="referrals" element={<Referrals />} />
              <Route path="link-in-bio" element={<LinkInBio />} />
              <Route path="admin" element={<AdminDashboard />} />

              {/* Old pages that duplicated the Posts (queue) page */}
              <Route path="posts" element={<Navigate to="/app/queue" replace />} />
              <Route path="evergreen" element={<Navigate to="/app/queue" replace />} />
              <Route path="create-post" element={<Navigate to="/app/queue" replace state={{ openCreateModal: true }} />} />
              <Route path="*" element={<AppRouteFallback />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>

        {/* Floating Help & Feedback Button */}
        <FloatingHelpButton />

        {/* Keyboard Shortcuts Modals */}
        <CommandPalette
          opened={commandPaletteOpened}
          onClose={closeCommandPalette}
          isMac={isMac}
        />
        <KeyboardShortcutsModal
          opened={helpModalOpened}
          onClose={closeHelpModal}
          isMac={isMac}
        />

        {/* Email Preference Modal - shows once for new users */}
        <EmailPreferenceModal />
      </AppShell.Main>
    </AppShell>
    </>
  );
};

const AppContent = (): JSX.Element => {
  const { colorScheme } = useTheme();

  // Theme-aware CSS variables resolver
  // Provides theme colors as CSS variables for use in stylesheets
  const cssVariablesResolver: CSSVariablesResolver = () => {
    const lightColors = getThemeColors('light');
    const darkColors = getThemeColors('dark');

    return {
      // Common variables available in both themes
      variables: {
        '--theme-bg-primary': colorScheme === 'dark' ? darkColors.background.primary : lightColors.background.primary,
        '--theme-bg-secondary': colorScheme === 'dark' ? darkColors.background.secondary : lightColors.background.secondary,
        '--theme-bg-tertiary': colorScheme === 'dark' ? darkColors.background.tertiary : lightColors.background.tertiary,
        '--theme-bg-card': colorScheme === 'dark' ? darkColors.background.card : lightColors.background.card,
        '--theme-bg-hover': colorScheme === 'dark' ? darkColors.background.hover : lightColors.background.hover,
        '--theme-text-primary': colorScheme === 'dark' ? darkColors.text.primary : lightColors.text.primary,
        '--theme-text-secondary': colorScheme === 'dark' ? darkColors.text.secondary : lightColors.text.secondary,
        '--theme-text-tertiary': colorScheme === 'dark' ? darkColors.text.tertiary : lightColors.text.tertiary,
        '--theme-text-muted': colorScheme === 'dark' ? darkColors.text.muted : lightColors.text.muted,
        '--theme-border-primary': colorScheme === 'dark' ? darkColors.border.primary : lightColors.border.primary,
        '--theme-border-secondary': colorScheme === 'dark' ? darkColors.border.secondary : lightColors.border.secondary,
        '--theme-border-muted': colorScheme === 'dark' ? darkColors.border.muted : lightColors.border.muted,
        '--theme-shadow-sm': colorScheme === 'dark' ? darkColors.shadow.sm : lightColors.shadow.sm,
        '--theme-shadow-md': colorScheme === 'dark' ? darkColors.shadow.md : lightColors.shadow.md,
        '--theme-shadow-lg': colorScheme === 'dark' ? darkColors.shadow.lg : lightColors.shadow.lg,
      },
      // Light theme specific overrides
      light: {
        '--theme-shadow': lightColors.shadow.md,
        '--mantine-color-dimmed': lightColors.text.secondary,
        '--mantine-color-text': lightColors.text.primary,
        '--mantine-color-default-border': '#d9d3cc',
        // "light" variant = the design's soft accent
        '--mantine-color-violet-light': '#fff0e5',
        '--mantine-color-violet-light-hover': '#ffe4cc',
        '--mantine-color-violet-light-color': '#b13a0a',
      },
      // Dark theme specific overrides
      dark: {
        '--theme-shadow': darkColors.shadow.md,
        '--mantine-color-dimmed': darkColors.text.secondary,
        '--mantine-color-default-hover': darkColors.background.hover,
        '--mantine-color-default-color': darkColors.text.primary,
        '--mantine-color-body': darkColors.background.card,
        '--mantine-color-violet-light': '#3a1f0e',
        '--mantine-color-violet-light-hover': '#4a2812',
        '--mantine-color-violet-light-color': '#fdba74',
      },
    };
  };

  return (
    <MantineProvider theme={createTheme(colorScheme)} cssVariablesResolver={cssVariablesResolver} forceColorScheme={colorScheme}>
      <CelebrationProvider>
        <Notifications position="top-right" />
        <Router>
        <DevEnvironmentBanner />
        <ImpersonationBanner />
        <VerifyEmailBanner />
        <MobileLoginHandler />
        <Routes>
          {/* Public routes */}
          <Route path="/" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <Landing />
            </Suspense>
          } />
          <Route path="/landing" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <Landing />
            </Suspense>
          } />
          <Route path="/login" element={
            <Suspense fallback={<LoadingFallback message="Loading login..." />}>
              <LoginSignupPage />
            </Suspense>
          } />
          <Route path="/signup" element={
            <Suspense fallback={<LoadingFallback message="Loading signup..." />}>
              <LoginSignupPage initialView="signup" />
            </Suspense>
          } />
          <Route path="/verify-email" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <EmailVerificationPending />
            </Suspense>
          } />
          <Route path="/forgot-password" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <ForgotPassword />
            </Suspense>
          } />
          <Route path="/privacy" element={
            <Suspense fallback={<LoadingFallback message="Loading privacy policy..." />}>
              <PrivacyPolicy />
            </Suspense>
          } />
          <Route path="/terms" element={
            <Suspense fallback={<LoadingFallback message="Loading terms..." />}>
              <Terms />
            </Suspense>
          } />
          <Route path="/blog" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <Blog />
            </Suspense>
          } />
          <Route path="/social-media-tips" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <BlogTips />
            </Suspense>
          } />
          <Route path="/blog/hashtags-on-threads" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <HashtagsThreadsArticle />
            </Suspense>
          } />
          <Route path="/blog/social-media-2026" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <SocialMedia2026Article />
            </Suspense>
          } />
          <Route path="/blog/best-times-to-post-instagram" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <BestTimesToPostInstagramArticle />
            </Suspense>
          } />
          <Route path="/blog/best-times-to-post-on-threads" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <BestTimesToPostThreadsArticle />
            </Suspense>
          } />
          <Route path="/blog/post-to-threads-bluesky-mastodon" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <PostToThreadsBlueskyMastodonArticle />
            </Suspense>
          } />
          <Route path="/blog/how-to-schedule-threads-posts" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <ScheduleThreadsPostsArticle />
            </Suspense>
          } />
          <Route path="/help" element={
            <Suspense fallback={<LoadingFallback message="Loading help center..." />}>
              <HelpCenter />
            </Suspense>
          } />
          <Route path="/help/:section" element={
            <Suspense fallback={<LoadingFallback message="Loading help..." />}>
              <HelpCenter />
            </Suspense>
          } />
          <Route path="/help/:section/:page" element={
            <Suspense fallback={<LoadingFallback message="Loading article..." />}>
              <HelpCenter />
            </Suspense>
          } />
          {legacyRedirectRoutes()}
          <Route path="/auth/callback" element={
            <Suspense fallback={<LoadingFallback message="Completing sign-in..." />}>
              <AuthCallback />
            </Suspense>
          } />
          <Route path="/auth/popup-callback" element={
            <Suspense fallback={<LoadingFallback message="Completing sign-in..." />}>
              <AuthPopupCallback />
            </Suspense>
          } />
          <Route path="/auth/instagram/callback" element={
            <Suspense fallback={<LoadingFallback message="Connecting Instagram..." />}>
              <InstagramCallback />
            </Suspense>
          } />
          <Route path="/data-deletion" element={
            <Suspense fallback={<LoadingFallback message="Loading..." />}>
              <DataDeletion />
            </Suspense>
          } />
          <Route path="/tools" element={
            <Suspense fallback={<LoadingFallback message="Loading tools..." />}>
              <FreeTools />
            </Suspense>
          } />
          <Route path="/thread-creator" element={
            <Suspense fallback={<LoadingFallback message="Loading tool..." />}>
              <FreeTools />
            </Suspense>
          } />
          <Route path="/image-resizer" element={
            <Suspense fallback={<LoadingFallback message="Loading tool..." />}>
              <FreeTools />
            </Suspense>
          } />
          <Route path="/color-extractor" element={
            <Suspense fallback={<LoadingFallback message="Loading tool..." />}>
              <FreeTools />
            </Suspense>
          } />
          <Route path="/utm-builder" element={
            <Suspense fallback={<LoadingFallback message="Loading tool..." />}>
              <FreeTools />
            </Suspense>
          } />
          <Route path="/image-compressor" element={
            <Suspense fallback={<LoadingFallback message="Loading tool..." />}>
              <FreeTools />
            </Suspense>
          } />

          {/* Public Link in Bio pages */}
          <Route path="/link/:slug" element={
            <Suspense fallback={<LoadingFallback message="Loading page..." />}>
              <PublicLinkInBio />
            </Suspense>
          } />

          {/* Legacy route redirects - redirect to app paths */}
          <Route path="/dashboard" element={<Navigate to="/app/dashboard" replace />} />
          <Route path="/analytics" element={<Navigate to="/app/analytics" replace />} />
          <Route path="/posts" element={<Navigate to="/app/posts" replace />} />
          <Route path="/settings" element={<Navigate to="/app/settings" replace />} />
          <Route path="/queue" element={<Navigate to="/app/queue" replace />} />
          <Route path="/upgrade" element={<Navigate to="/app/upgrade" replace />} />
          <Route path="/admin" element={<Navigate to="/app/admin" replace />} />

          {/* Plan Selection - Full screen without sidebar (but requires auth) */}
          <Route path="/app/plan-selection" element={
            <PrivateRoute skipPlanCheck>
              <Suspense fallback={<LoadingFallback message="Loading..." />}>
                <PlanSelection />
              </Suspense>
            </PrivateRoute>
          } />

          {/* Welcome / Onboarding - Full screen without sidebar (but requires auth) */}
          <Route path="/app/welcome" element={
            <PrivateRoute>
              <Suspense fallback={<LoadingFallback message="Loading..." />}>
                <Welcome />
              </Suspense>
            </PrivateRoute>
          } />

          {/* Private routes with sidebar */}
          <Route path="/app/*" element={
            <PrivateRoute>
              <ProtectedApp />
            </PrivateRoute>
          } />

          {/* Catch-all route for unknown URLs */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
      </CelebrationProvider>
    </MantineProvider>
  );
};

function App(): JSX.Element {
  const googleClientId = process.env.REACT_APP_GOOGLE_CLIENT_ID;

  if (!googleClientId) {
    console.error('REACT_APP_GOOGLE_CLIENT_ID is not defined in environment variables');
  }

  return (
    <ErrorBoundary level="app">
      {/* A missing client ID is logged above; the provider still renders so public pages work */}
      <GoogleOAuthProvider clientId={googleClientId as string}>
        <LanguageProvider>
          <ThemeProvider>
            <AuthProvider>
              <ImpersonationProvider>
                <BillingProvider>
                  <BrandSetProvider>
                    <AccountProvider>
                      <AppContent />
                    </AccountProvider>
                  </BrandSetProvider>
                </BillingProvider>
              </ImpersonationProvider>
            </AuthProvider>
          </ThemeProvider>
        </LanguageProvider>
      </GoogleOAuthProvider>
    </ErrorBoundary>
  );
}

export default App;
