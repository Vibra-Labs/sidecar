import React from 'react';
import { render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import LinkInBioView from '../../components/linkInBio/LinkInBioView';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, fallback) => (typeof fallback === 'string' ? fallback : fallback?.defaultValue || key) }),
}));

const renderView = (page) => render(
  <HelmetProvider>
    <LinkInBioView page={page} links={[{ id: 'l1', title: 'Shop', url: 'https://a.co' }]} />
  </HelmetProvider>
);

describe('LinkInBioView theme', () => {
  it('renders the Sidecar look when the page has no saved theme', () => {
    renderView({ title: 'edgar', bio: 'Hello' });
    const view = screen.getByTestId('lib-view');

    expect(view.style.getPropertyValue('--lib-avatar-bg')).toBe('#f97316');
    expect(view.style.getPropertyValue('--lib-avatar-ink')).toBe('#ffffff');
    expect(view.style.getPropertyValue('--lib-btn-border')).toBe('#e8e4de');
    expect(view.style.getPropertyValue('--lib-btn-bg')).toBe('#ffffff');
    expect(screen.getByText('Hello')).toHaveStyle({ color: '#5c5650' });
  });

  it('keeps a saved Classic page looking as before', () => {
    renderView({
      title: 'edgar',
      bio: 'Hello',
      theme: {
        backgroundColor: '#ffffff',
        textColor: '#000000',
        buttonColor: '#7c3aed',
        buttonTextColor: '#ffffff',
        buttonStyle: 'rounded',
        fontFamily: 'Inter',
      },
    });
    const view = screen.getByTestId('lib-view');

    expect(view.style.getPropertyValue('--lib-avatar-bg')).toBe('#7c3aed');
    expect(view.style.getPropertyValue('--lib-btn-border')).toBe('transparent');
    expect(screen.getByText('Hello')).not.toHaveAttribute('style');
  });
});
