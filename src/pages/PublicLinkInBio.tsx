import React, { useState, useEffect } from 'react';
import { Loader } from '@mantine/core';
import { useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import linkInBioService from '../services/linkInBioService';
import LinkInBioView, { LinkInBioLink, LinkInBioPageView } from '../components/linkInBio/LinkInBioView';

export type PublicLinkInBioProps = Record<string, never>;

interface PublicPage extends LinkInBioPageView {
  links?: LinkInBioLink[];
  seoTitle?: string;
  seoDescription?: string;
}

const centeredStyle: React.CSSProperties = {
  minHeight: '100vh',
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  background: 'var(--bg)',
  color: 'var(--ink)',
  textAlign: 'center',
};

const PublicLinkInBio = (): JSX.Element => {
  const { slug = '' } = useParams<{ slug: string }>();
  const { t } = useTranslation();
  const [page, setPage] = useState<PublicPage | null>(null);
  const [showBranding, setShowBranding] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;

    const loadPage = async (): Promise<void> => {
      try {
        setLoading(true);
        setError(null);
        const result = await linkInBioService.getPublicPage(slug);
        if (!isActive) return;
        setPage((result.page as PublicPage | undefined) ?? null);
        // Show branding for free users (default true if not specified)
        setShowBranding(result.showBranding !== false);
      } catch (err) {
        console.error('Failed to load page:', err);
        if (isActive) setError((err instanceof Error && err.message) || 'Page not found');
      } finally {
        if (isActive) setLoading(false);
      }
    };

    loadPage();
    return (): void => {
      isActive = false;
    };
  }, [slug]);

  // Fire-and-forget: the real <a> opens the link, tracking never blocks navigation
  const handleLinkClick = (link: LinkInBioLink): void => {
    linkInBioService.trackClick(slug, link.id).catch((err: unknown) => {
      console.warn('Failed to track click:', err);
    });
  };

  if (loading) {
    return (
      <div style={centeredStyle} role="status" aria-live="polite">
        <Loader size="md" aria-label={t('linkInBio.public.loading', 'Loading page')} />
      </div>
    );
  }

  if (error || !page) {
    return (
      <main style={centeredStyle}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, lineHeight: '34px', fontWeight: 650, letterSpacing: '-0.02em' }}>
            {t('linkInBio.public.notFoundTitle', 'Page not found')}
          </h1>
          <p style={{ margin: '8px 0 20px', fontSize: 15, lineHeight: '22px', color: 'var(--ink-muted)' }}>
            {t('linkInBio.public.notFoundBody', "This link page doesn't exist or has been removed.")}
          </p>
          <a className="sc-btn" href="/">
            {t('linkInBio.public.goHome', 'Go home')}
          </a>
        </div>
      </main>
    );
  }

  const description = page.seoDescription || page.bio || `${page.title}'s links`;
  const title = page.seoTitle || page.title;

  return (
    <>
      <Helmet>
        <title>{`${title} - Link in Bio`}</title>
        <meta name="description" content={description} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        {page.avatarUrl && <meta property="og:image" content={page.avatarUrl} />}
      </Helmet>

      <LinkInBioView
        page={page}
        links={page.links || []}
        showBranding={showBranding}
        onLinkClick={handleLinkClick}
      />
    </>
  );
};

export default PublicLinkInBio;
