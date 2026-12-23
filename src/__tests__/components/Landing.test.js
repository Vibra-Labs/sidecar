import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders, resetAllMocks } from '../utils/setupTestUtils';
import Landing from '../../pages/Landing';
import analyticsService from '../../services/analyticsService';
import {
  ANNUAL_PRICE,
  ANNUAL_SAVINGS_PERCENT,
  FREE_LIMITS,
  MONTHLY_PRICE,
  PRO_LIMITS,
} from '../../config/pricing';

jest.mock('../../services/analyticsService', () => ({
  __esModule: true,
  default: {
    trackFunnelSignup: jest.fn(),
    trackPageView: jest.fn(),
    trackLandingEvent: jest.fn(),
    trackClarityTag: jest.fn(),
    setConsent: jest.fn(),
    setUserId: jest.fn(),
  },
}));

// t(key, default | { defaultValue, ...vars }) -> known copy, else the default with vars filled in
const TRANSLATIONS = {
  'landing.hero.subtitle': 'Sidecar drafts a week of posts in your voice and schedules them at your best times. You just approve.',
  'landing.pricing.sectionTitle': 'Simple pricing',
  'landing.pricing.free.title': 'Free',
  'landing.pricing.free.period': '/month',
  'landing.pricing.billingPeriod.monthly': 'Monthly',
};
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => {
      if (TRANSLATIONS[key]) return TRANSLATIONS[key];
      const template = typeof options === 'string' ? options : options?.defaultValue;
      if (!template) return key;
      return template.replace(/{{(\w+)}}/g, (_, name) => String(options[name]));
    },
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }) => children,
}));

describe('Landing', () => {
  beforeEach(() => {
    resetAllMocks();
  });

  test('says what Sidecar does in one heading', () => {
    renderWithProviders(<Landing />, { authValue: { currentUser: null } });

    expect(
      screen.getByRole('heading', { level: 1, name: /a whole week of posts, written and scheduled at once/i })
    ).toBeInTheDocument();
    ['Threads', 'Instagram', 'Facebook', 'Bluesky', 'Mastodon', 'Telegram'].forEach((platform) => {
      expect(screen.getAllByText(platform).length).toBeGreaterThan(0);
    });
  });

  test('shows real pricing from config', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Landing />, { authValue: { currentUser: null } });

    expect(screen.getByText('$0')).toBeInTheDocument();
    expect(screen.getByText(`$${MONTHLY_PRICE}`)).toBeInTheDocument();
    expect(
      screen.getByText(`${FREE_LIMITS.aiPostsPerMonth} AI drafts and ${FREE_LIMITS.analysesPerMonth} AI analyses a month`)
    ).toBeInTheDocument();
    expect(
      screen.getByText(`${PRO_LIMITS.aiPostsPerMonth} AI drafts and ${PRO_LIMITS.analysesPerMonth} AI analyses a month`)
    ).toBeInTheDocument();
    expect(screen.getByText(`Free plan, no card needed. Professional is $${MONTHLY_PRICE} a month.`)).toBeInTheDocument();

    const yearly = screen.getByRole('button', { name: `Yearly, save ${ANNUAL_SAVINGS_PERCENT}%` });
    expect(yearly).toHaveAttribute('aria-pressed', 'false');
    await user.click(yearly);
    expect(yearly).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(`$${ANNUAL_PRICE}`)).toBeInTheDocument();
    expect(screen.queryByText(`$${MONTHLY_PRICE}`)).not.toBeInTheDocument();
  });

  test('has no invented stats or testimonials', () => {
    renderWithProviders(<Landing />, { authValue: { currentUser: null } });

    expect(screen.queryByText(/hours saved/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/engagement growth/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/save 50%/i)).not.toBeInTheDocument();
  });

  test('sign-up CTAs go to /signup and are tracked', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Landing />, { authValue: { currentUser: null } });

    expect(analyticsService.trackFunnelSignup).toHaveBeenCalledWith('1_landing_viewed', expect.any(Object));

    const ctas = screen.getAllByRole('link', { name: /^start free$/i });
    expect(ctas.length).toBeGreaterThan(0);
    ctas.forEach((link) => expect(link).toHaveAttribute('href', '/signup'));
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: /see how it works/i })).toHaveAttribute('href', '#batch');
    expect(screen.getByRole('link', { name: /^pricing$/i })).toHaveAttribute('href', '/#pricing');

    await user.click(ctas[0]);
    expect(analyticsService.trackFunnelSignup).toHaveBeenCalledWith('2_cta_clicked', expect.any(Object));
  });

  test('footer links point at real routes', () => {
    renderWithProviders(<Landing />, { authValue: { currentUser: null } });

    const toolLinks = screen.getAllByRole('link', { name: /free tools/i });
    toolLinks.forEach((link) => expect(link).toHaveAttribute('href', '/tools'));
    [
      ['Blog', '/blog'],
      ['Help center', '/help'],
      ['Privacy', '/privacy'],
      ['Terms', '/terms'],
      ['Data deletion', '/data-deletion'],
    ].forEach(([name, href]) => {
      screen.getAllByRole('link', { name }).forEach((link) => expect(link).toHaveAttribute('href', href));
    });
  });
});
