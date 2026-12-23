import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { legacyRedirectRoutes } from '../../components/LegacyRedirects';

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/privacy" element={<div>Privacy page</div>} />
        <Route path="/tools" element={<div>Tools page</div>} />
        {legacyRedirectRoutes()}
      </Routes>
    </MemoryRouter>
  );
}

describe('legacy redirects', () => {
  test('/privacy-policy redirects to /privacy', () => {
    renderAt('/privacy-policy');
    expect(screen.getByText('Privacy page')).toBeInTheDocument();
  });

  test('/free-tools redirects to /tools', () => {
    renderAt('/free-tools');
    expect(screen.getByText('Tools page')).toBeInTheDocument();
  });
});
