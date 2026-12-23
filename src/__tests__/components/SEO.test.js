import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import SEO from '../../components/SEO';

describe('SEO Component', () => {
    const originalLocation = window.location;

    beforeAll(() => {
        delete window.location;
        window.location = { ...originalLocation, hostname: 'sidecar.bz' };
    });

    afterAll(() => {
        window.location = originalLocation;
    });

    const renderSEO = (props) => {
        return render(
            <HelmetProvider>
                <SEO {...props} />
            </HelmetProvider>
        );
    };

    it.each([
        ['sidecar.bz', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'],
        ['localhost', 'noindex, nofollow'],
        ['sidecar-dev.web.app', 'noindex, nofollow'],
    ])('robots tag on %s is "%s"', async (hostname, expected) => {
        window.location.hostname = hostname;
        renderSEO({ title: 'Test Page' });

        await waitFor(() => {
            expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', expected);
        });
    });

    it('defaults the share image to the 1200x630 card with dimensions', async () => {
        window.location.hostname = 'sidecar.bz';
        window.location.origin = 'https://sidecar.bz';
        renderSEO({ title: 'Test Page', url: '/blog' });

        await waitFor(() => {
            expect(document.querySelector('meta[property="og:image"]')).toHaveAttribute('content', 'https://sidecar.bz/og-image.png');
            expect(document.querySelector('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
            expect(document.querySelector('meta[property="og:image:height"]')).toHaveAttribute('content', '630');
        });
    });

    it('emits a single hreflang set using the lang query parameter for Spanish', async () => {
        window.location.hostname = 'sidecar.bz';
        window.location.origin = 'https://sidecar.bz';
        renderSEO({ title: 'Test Page', url: '/blog' });

        await waitFor(() => {
            expect(document.querySelector('link[hreflang="en"]')).toHaveAttribute('href', 'https://sidecar.bz/blog');
            expect(document.querySelector('link[hreflang="es"]')).toHaveAttribute('href', 'https://sidecar.bz/blog?lang=es');
            expect(document.querySelector('link[hreflang="x-default"]')).toHaveAttribute('href', 'https://sidecar.bz/blog');
        });
    });

    it('uses the production origin for canonical URLs even when rendered elsewhere', async () => {
        window.location.hostname = 'localhost';
        window.location.origin = 'http://localhost:45678';
        renderSEO({ title: 'Test Page', url: '/blog' });

        await waitFor(() => {
            expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://sidecar.bz/blog');
            expect(document.querySelector('meta[property="og:image"]')).toHaveAttribute('content', 'https://sidecar.bz/og-image.png');
        });
    });
});
