import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AppRouteFallback from '../../components/AppRouteFallback';

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app/dashboard" element={<div>Dashboard page</div>} />
        <Route path="/app/*" element={<AppRouteFallback />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('AppRouteFallback', () => {
  test('redirects unknown /app routes to the dashboard', () => {
    renderAt('/app/setting');
    expect(screen.getByText('Dashboard page')).toBeInTheDocument();
  });
});
