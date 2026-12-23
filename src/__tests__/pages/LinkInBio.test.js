import React from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { Route, Routes } from 'react-router-dom';
import { renderWithProviders } from '../utils/testUtils';
import LinkInBio from '../../pages/LinkInBio';
import PublicLinkInBio from '../../pages/PublicLinkInBio';
import linkInBioService from '../../services/linkInBioService';
import { useBilling } from '../../contexts/BillingContext';
import { FREE_LIMITS, PRO_LIMITS } from '../../config/pricing';
import analyticsService from '../../services/analyticsService';

// t() that applies defaultValue and {{interpolation}}
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, optionsOrDefault) => {
      const options = typeof optionsOrDefault === 'string' ? { defaultValue: optionsOrDefault } : optionsOrDefault || {};
      const text = options.defaultValue || key;
      return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options[name] ?? ''));
    },
    i18n: { language: 'en' },
  }),
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1', photoURL: null } }),
}));

jest.mock('../../contexts/BillingContext', () => ({
  useBilling: jest.fn(),
}));

jest.mock('../../services/analyticsService', () => ({
  __esModule: true,
  default: { trackEvent: jest.fn() },
}));

jest.mock('../../services/mediaUploadService', () => ({
  __esModule: true,
  default: { uploadImages: jest.fn() },
}));

jest.mock('../../services/linkInBioService', () => {
  const actual = jest.requireActual('../../services/linkInBioService').default;
  return {
    __esModule: true,
    default: {
      getPages: jest.fn(),
      getAnalytics: jest.fn(),
      updatePage: jest.fn(),
      updateLink: jest.fn(),
      deleteLink: jest.fn(),
      checkSlugAvailability: jest.fn(),
      getPublicPage: jest.fn(),
      trackClick: jest.fn(),
      getPublicUrl: (slug) => `https://sidecar.bz/link/${slug}`,
      generateSlug: (text) => actual.generateSlug(text),
      getThemePresets: () => actual.getThemePresets(),
    },
  };
});

const page = {
  id: 'p1',
  title: 'Edgar',
  slug: 'edgar',
  bio: 'Hello there',
  isPublished: true,
  theme: { backgroundColor: '#0a0a0a', textColor: '#00ff88', buttonColor: '#00ff88', buttonTextColor: '#0a0a0a', buttonStyle: 'square' },
  links: [
    { id: 'l1', title: 'Website', url: 'https://example.com', clicks: 12, isActive: true },
    { id: 'l2', title: 'Hidden one', url: 'https://hidden.example', clicks: 0, isActive: false },
  ],
};

const renderWithHelmet = (ui, options) => renderWithProviders(<HelmetProvider>{ui}</HelmetProvider>, options);

describe('LinkInBio editor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useBilling.mockReturnValue({ isPremium: false });
    linkInBioService.getPages.mockResolvedValue({ pages: [page] });
    linkInBioService.getAnalytics.mockResolvedValue({
      summary: { totalViews: 200, totalClicks: 25 },
      topLinks: [{ id: 'l1', title: 'Website', clicks: 25 }],
    });
    linkInBioService.updatePage.mockResolvedValue({ page });
  });

  test('shows the header URL, stat tiles and link rows with click counts', async () => {
    renderWithHelmet(<LinkInBio />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Link in bio' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'sidecar.bz/link/edgar' })).toHaveAttribute('href', 'https://sidecar.bz/link/edgar');
    expect(await screen.findByText('12.5%')).toBeInTheDocument();
    expect(screen.getByText('200')).toBeInTheDocument();

    const linksCard = screen.getByRole('region', { name: 'Links' });
    expect(within(linksCard).getByText(`2 of ${FREE_LIMITS.linksPerPage} links`)).toBeInTheDocument();
    expect(within(linksCard).getAllByText('12 clicks').length).toBeGreaterThan(0);
    expect(within(linksCard).getByRole('button', { name: 'Edit Website' })).toBeInTheDocument();
  });

  test('tracks the dashboard view with an event properties object', async () => {
    renderWithHelmet(<LinkInBio />);
    await screen.findByRole('heading', { level: 1, name: 'Link in bio' });

    expect(analyticsService.trackEvent).toHaveBeenCalledWith('link_in_bio', {
      action: 'page_view',
      label: 'link_in_bio_dashboard',
    });
  });

  test('live preview renders only active links in the page theme', async () => {
    renderWithHelmet(<LinkInBio />);
    const preview = await screen.findByRole('complementary', { name: 'Preview' });

    expect(within(preview).getByText('Website')).toBeInTheDocument();
    expect(within(preview).queryByText('Hidden one')).toBeNull();
    expect(within(preview).getByTestId('lib-view')).toHaveStyle({ background: '#0a0a0a' });
  });

  test('uses Pro limits from pricing config', async () => {
    useBilling.mockReturnValue({ isPremium: true });
    renderWithHelmet(<LinkInBio />);
    expect(await screen.findByText(`2 of ${PRO_LIMITS.linksPerPage} links`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New page' })).toBeInTheDocument();
  });

  test('free users cannot create a second page', async () => {
    renderWithHelmet(<LinkInBio />);
    await screen.findByRole('heading', { level: 1, name: 'Link in bio' });
    expect(screen.queryByRole('button', { name: 'New page' })).toBeNull();
  });

  test('checks slug availability before saving and blocks taken slugs', async () => {
    linkInBioService.checkSlugAvailability.mockResolvedValue({ available: false });
    renderWithHelmet(<LinkInBio />);
    const input = await screen.findByLabelText(/Page URL/);

    fireEvent.change(input, { target: { value: 'Taken Name' } });
    fireEvent.blur(input);

    await waitFor(() => expect(linkInBioService.checkSlugAvailability).toHaveBeenCalledWith('taken-name'));
    expect(await screen.findByText('That URL is already taken')).toBeInTheDocument();
    expect(linkInBioService.updatePage).not.toHaveBeenCalled();
  });

  test('saves an available slug', async () => {
    linkInBioService.checkSlugAvailability.mockResolvedValue({ available: true });
    linkInBioService.updatePage.mockResolvedValue({ page: { ...page, slug: 'new-name' } });
    renderWithHelmet(<LinkInBio />);
    const input = await screen.findByLabelText(/Page URL/);

    fireEvent.change(input, { target: { value: 'new-name' } });
    fireEvent.blur(input);

    await waitFor(() => expect(linkInBioService.updatePage).toHaveBeenCalledWith('p1', { slug: 'new-name' }));
    expect(await screen.findByRole('link', { name: 'sidecar.bz/link/new-name' })).toBeInTheDocument();
  });

  test('toggles a link on the page', async () => {
    linkInBioService.updateLink.mockResolvedValue({});
    renderWithHelmet(<LinkInBio />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Show Hidden one on page' }));
    await waitFor(() => expect(linkInBioService.updateLink).toHaveBeenCalledWith('p1', 'l2', { isActive: true }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Show Hidden one on page' })).toBeChecked());
  });
});

describe('PublicLinkInBio', () => {
  const renderPublic = () =>
    renderWithHelmet(
      <Routes>
        <Route path="/link/:slug" element={<PublicLinkInBio />} />
      </Routes>,
      { initialEntries: ['/link/edgar'] }
    );

  beforeEach(() => {
    jest.clearAllMocks();
    linkInBioService.trackClick.mockResolvedValue(undefined);
  });

  test('renders links as real anchors and tracks clicks', async () => {
    linkInBioService.getPublicPage.mockResolvedValue({
      page: { title: 'Edgar', bio: 'Hi', theme: page.theme, links: [page.links[0]] },
      showBranding: true,
    });
    renderPublic();

    const link = await screen.findByRole('link', { name: /Website/ });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('heading', { level: 1, name: 'Edgar' })).toBeInTheDocument();

    fireEvent.click(link);
    expect(linkInBioService.trackClick).toHaveBeenCalledWith('edgar', 'l1');
    expect(screen.getByRole('link', { name: 'Made with Sidecar' })).toHaveAttribute('href', '/?ref=linkinbio');
  });

  test('hides branding for Pro owners', async () => {
    linkInBioService.getPublicPage.mockResolvedValue({ page: { title: 'Edgar', links: [] }, showBranding: false });
    renderPublic();
    await screen.findByRole('heading', { level: 1, name: 'Edgar' });
    expect(screen.queryByText('Made with Sidecar')).toBeNull();
  });

  test('shows a not found state', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    linkInBioService.getPublicPage.mockRejectedValue(new Error('Page not found'));
    renderPublic();
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/');
    console.error.mockRestore();
  });
});
