import React from 'react';
import { render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import Terms from '../../pages/Terms';
import { GUARANTEE_DAYS } from '../../config/pricing';

jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => ({ colorScheme: 'light' }),
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ currentUser: null }),
}));

jest.mock('../../components/SEO', () => (props) => <div data-testid="seo" data-title={props.title} />);

const renderTerms = () =>
  render(
    <HelmetProvider>
      <MantineProvider>
        <MemoryRouter initialEntries={['/terms']}>
          <Terms />
        </MemoryRouter>
      </MantineProvider>
    </HelmetProvider>
  );

describe('Terms page', () => {
  test('states the money-back guarantee using the pricing config', () => {
    renderTerms();
    expect(screen.getByText(new RegExp(`${GUARANTEE_DAYS}-day money-back guarantee`, 'i'))).toBeInTheDocument();
  });
});
