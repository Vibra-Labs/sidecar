import React from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders, resetAllMocks } from '../utils/setupTestUtils';
import FreeTools from '../../pages/FreeTools';
import analyticsService from '../../services/analyticsService';

jest.mock('../../services/analyticsService', () => ({
  __esModule: true,
  default: {
    trackPageView: jest.fn(),
    trackFeatureUsage: jest.fn(),
    trackFunnelSignup: jest.fn(),
    trackClarityTag: jest.fn(),
    setConsent: jest.fn(),
    setUserId: jest.fn(),
  },
}));

// t(key, default | { defaultValue, ...vars }) -> the English default with vars filled in
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options) => {
      const template = typeof options === 'string' ? options : options?.defaultValue;
      if (!template) return key;
      return template.replace(/{{(\w+)}}/g, (_, name) => String(options[name]));
    },
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }) => children,
}));

const renderAt = (path) => renderWithProviders(<FreeTools />, {
  initialEntries: [path],
  authValue: { currentUser: null },
});

// Inactive tools stay mounted but hidden, so include hidden elements in the query
const toolPanel = (name) => screen.getByRole('region', { name, hidden: true });

describe('FreeTools', () => {
  beforeEach(() => {
    resetAllMocks();
    jest.clearAllMocks();
  });

  test('shows a page heading and the resizer by default on /tools', () => {
    renderAt('/tools');

    expect(screen.getByRole('heading', { level: 1, name: /free tools for social media creators/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /image resizer/i })).toHaveAttribute('aria-pressed', 'true');
    expect(toolPanel(/social media image resizer/i)).toBeVisible();
    expect(analyticsService.trackPageView).toHaveBeenCalledWith('Free Tools', '/tools');
  });

  test('preselects the tool that matches the route', () => {
    renderAt('/utm-builder');

    expect(screen.getByRole('button', { name: /utm builder/i })).toHaveAttribute('aria-pressed', 'true');
    expect(toolPanel(/utm link builder/i)).toBeVisible();
    expect(toolPanel(/social media image resizer/i)).not.toBeVisible();
  });

  test('builds a UTM link from labeled inputs', async () => {
    renderAt('/utm-builder');

    await userEvent.type(screen.getByLabelText(/website url/i), 'example.com');
    await userEvent.type(screen.getByLabelText(/campaign source/i), 'threads');

    expect(screen.getByText('https://example.com/?utm_source=threads')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy url/i })).toBeEnabled();
  });

  test('switching tools shows the chosen tool and splits a thread', async () => {
    renderAt('/tools');

    await userEvent.click(screen.getByRole('button', { name: /thread splitter/i }));
    expect(toolPanel(/thread splitter and preview/i)).toBeVisible();
    expect(analyticsService.trackFeatureUsage).toHaveBeenCalledWith('free_tools', 'tool_selected', { tool: 'thread-creator' });

    await userEvent.click(screen.getByRole('button', { name: /classic \(140\)/i }));
    await userEvent.type(screen.getByLabelText(/your text/i), 'word '.repeat(40).trim());

    expect(screen.getByText(/199 characters · 2 posts/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy post 2/i })).toBeInTheDocument();
  });

  test('ends with a Start free call to action that goes to signup', async () => {
    renderAt('/tools');

    const cta = screen.getByRole('region', { name: /schedule it everywhere/i });
    const link = within(cta).getByRole('link', { name: 'Start free' });
    expect(link).toHaveAttribute('href', '/signup');

    await userEvent.click(link);
    expect(analyticsService.trackFunnelSignup).toHaveBeenCalledWith(
      '2_cta_clicked',
      expect.objectContaining({ cta_location: 'tools_bottom_cta' })
    );
  });
});
