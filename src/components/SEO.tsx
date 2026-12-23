import React from 'react';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';

const SITE_ORIGIN = 'https://sidecar.bz';

export interface SEOProps {
    title?: string;
    description?: string;
    keywords?: string;
    url?: string;
    image?: string;
    type?: string;
    /** Pass locale explicitly if needed, otherwise use i18n language */
    locale?: string;
}

const SEO = ({
    title,
    description,
    keywords,
    url,
    image = '/og-image.png',
    type = 'website',
    locale
}: SEOProps): JSX.Element => {
    const { i18n } = useTranslation();
    const currentLocale = locale || i18n.language || 'en';
    const siteTitle = 'Sidecar';
    const fullTitle = title ? `${title} | ${siteTitle}` : siteTitle;

    // Always use the production origin: prerendered HTML must not bake in localhost or the dev host
    const getAbsoluteUrl = (path?: string): string => {
        if (!path) return '';
        if (path.startsWith('http')) return path;
        return `${SITE_ORIGIN}${path.startsWith('/') ? '' : '/'}${path}`;
    };

    const absoluteUrl = getAbsoluteUrl(url);
    const absoluteImage = getAbsoluteUrl(image);

    // Spanish is served from the same route via ?lang=es
    const buildAlternateUrl = (lang: string): string => {
        if (!absoluteUrl) return '';
        if (lang !== 'es') return absoluteUrl;
        const separator = absoluteUrl.includes('?') ? '&' : '?';
        return `${absoluteUrl}${separator}lang=es`;
    };

    return (
        <Helmet>
            {/* HTML lang attribute */}
            <html lang={currentLocale} />

            {/* Standard Metadata */}
            <title>{fullTitle}</title>
            <meta name="description" content={description} />
            {keywords && <meta name="keywords" content={keywords} />}

            {/* Language and locale */}
            <meta property="og:locale" content={currentLocale === 'es' ? 'es_ES' : 'en_US'} />
            <meta property="og:locale:alternate" content={currentLocale === 'es' ? 'en_US' : 'es_ES'} />

            {/* Conditional Robots Tag */}
            {(typeof window !== 'undefined' && (window.location.hostname === 'sidecar-dev.web.app' || window.location.hostname === 'localhost')) ? (
                <meta name="robots" content="noindex, nofollow" />
            ) : (
                <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
            )}

            {/* Canonical URL */}
            <link rel="canonical" href={absoluteUrl} />

            {/* Hreflang tags for multilingual SEO */}
            {absoluteUrl && <link rel="alternate" hrefLang="en" href={buildAlternateUrl('en')} />}
            {absoluteUrl && <link rel="alternate" hrefLang="es" href={buildAlternateUrl('es')} />}
            {absoluteUrl && <link rel="alternate" hrefLang="x-default" href={buildAlternateUrl('en')} />}

            {/* Open Graph / Facebook */}
            <meta property="og:type" content={type} />
            <meta property="og:url" content={absoluteUrl} />
            <meta property="og:title" content={fullTitle} />
            <meta property="og:description" content={description} />
            <meta property="og:image" content={absoluteImage} />
            <meta property="og:image:width" content="1200" />
            <meta property="og:image:height" content="630" />
            <meta property="og:site_name" content={siteTitle} />

            {/* Twitter */}
            <meta name="twitter:card" content="summary_large_image" />
            <meta name="twitter:url" content={absoluteUrl} />
            <meta name="twitter:title" content={fullTitle} />
            <meta name="twitter:description" content={description} />
            <meta name="twitter:image" content={absoluteImage} />
        </Helmet>
    );
};

export default SEO;
