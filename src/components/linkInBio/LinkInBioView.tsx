import React from 'react';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import {
  IconBrandInstagram,
  IconBrandTwitter,
  IconBrandTiktok,
  IconBrandYoutube,
  IconBrandFacebook,
  IconBrandLinkedin,
  IconBrandThreads,
  IconCloud,
  IconBrandMastodon,
  IconExternalLink,
} from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import {
  resolveLinkTheme,
  isGradientBackground,
  getButtonRadius,
  getFontStylesheetUrl,
  getFontStack,
  LinkTheme,
} from '../../utils/linkInBio';
import './LinkInBioView.css';

interface SocialPlatform {
  label: string;
  icon: TablerIcon;
}

const SOCIAL_PLATFORMS: Record<string, SocialPlatform> = {
  instagram: { label: 'Instagram', icon: IconBrandInstagram },
  twitter: { label: 'Twitter/X', icon: IconBrandTwitter },
  tiktok: { label: 'TikTok', icon: IconBrandTiktok },
  youtube: { label: 'YouTube', icon: IconBrandYoutube },
  facebook: { label: 'Facebook', icon: IconBrandFacebook },
  linkedin: { label: 'LinkedIn', icon: IconBrandLinkedin },
  threads: { label: 'Threads', icon: IconBrandThreads },
  bluesky: { label: 'Bluesky', icon: IconCloud },
  mastodon: { label: 'Mastodon', icon: IconBrandMastodon },
};

/**
 * Renders a Link in bio page in the owner's chosen look.
 * Used by the public page (/link/:slug) and by the editor's live preview so they never drift.
 * In preview mode links are inert and the title is not a page heading.
 */
export interface LinkInBioSocialLink {
  platform: string;
  url?: string;
}

/** The parts of a Link in bio page this view renders. */
export interface LinkInBioPageView {
  title?: string;
  bio?: string;
  avatarUrl?: string | null;
  theme?: Partial<LinkTheme> | null;
  socialLinks?: LinkInBioSocialLink[];
}

export interface LinkInBioLink {
  id: string;
  title?: string;
  url?: string;
  thumbnailUrl?: string | null;
}

export interface LinkInBioViewProps {
  page?: LinkInBioPageView | null;
  links?: LinkInBioLink[] | null;
  showBranding?: boolean;
  onLinkClick?: (link: LinkInBioLink) => void;
  isPreview?: boolean;
}

type ViewStyle = React.CSSProperties & Record<`--${string}`, string>;

export function LinkInBioView({
  page,
  links,
  showBranding = false,
  onLinkClick,
  isPreview = false,
}: LinkInBioViewProps): JSX.Element {
  const { t } = useTranslation();
  const theme = resolveLinkTheme(page?.theme);
  const fontUrl = getFontStylesheetUrl(theme.fontFamily);
  const isLightPlain = !isGradientBackground(theme.backgroundColor)
    && ['#ffffff', '#fff', '#f8f7f4'].includes(String(theme.backgroundColor).toLowerCase());
  const TitleTag: 'p' | 'h1' = isPreview ? 'p' : 'h1';
  const Wrapper: 'div' | 'main' = isPreview ? 'div' : 'main';

  const style: ViewStyle = {
    background: theme.backgroundColor,
    color: theme.textColor,
    fontFamily: getFontStack(theme.fontFamily),
    '--lib-ink': theme.textColor,
    '--lib-btn-bg': theme.buttonColor,
    '--lib-btn-ink': theme.buttonTextColor,
    '--lib-btn-radius': `${getButtonRadius(theme.buttonStyle)}px`,
    '--lib-btn-border': theme.buttonBorderColor || 'transparent',
    '--lib-avatar-bg': theme.accentColor || theme.buttonColor,
    '--lib-avatar-ink': theme.accentColor ? '#ffffff' : theme.buttonTextColor,
    '--lib-avatar-ring': isLightPlain ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.3)',
  };

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>, link: LinkInBioLink): void => {
    if (isPreview) {
      event.preventDefault();
      return;
    }
    if (onLinkClick) onLinkClick(link);
  };

  // Middle-click opens a new tab without firing onClick, so track it too
  const handleAuxClick = (event: React.MouseEvent<HTMLAnchorElement>, link: LinkInBioLink): void => {
    if (!isPreview && event.button === 1 && onLinkClick) onLinkClick(link);
  };

  const inertProps: { tabIndex?: number } = isPreview ? { tabIndex: -1 } : {};

  return (
    <div
      className={`lib-view${isPreview ? ' is-preview' : ''}`}
      style={style}
      data-testid="lib-view"
      aria-hidden={isPreview || undefined}
    >
      {fontUrl && (
        <Helmet>
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link rel="stylesheet" href={fontUrl} />
        </Helmet>
      )}
      <Wrapper className="lib-view-inner">
        {page?.avatarUrl ? (
          <img className="lib-view-avatar" src={page.avatarUrl} alt="" width={96} height={96} />
        ) : (
          <span className="lib-view-avatar lib-view-initial" aria-hidden="true">
            {page?.title?.charAt(0) || ''}
          </span>
        )}

        <TitleTag className="lib-view-title">{page?.title}</TitleTag>
        {page?.bio && (
          <p
            className={`lib-view-bio${theme.mutedTextColor ? ' has-muted-color' : ''}`}
            style={theme.mutedTextColor ? { color: theme.mutedTextColor } : undefined}
          >
            {page.bio}
          </p>
        )}

        {page?.socialLinks && page.socialLinks.length > 0 && (
          <ul className="lib-view-social" aria-label={t('linkInBio.public.social', 'Social profiles')}>
            {page.socialLinks.map((social, index) => {
              const platform = SOCIAL_PLATFORMS[social.platform];
              if (!platform) return null;
              const Icon = platform.icon;
              return (
                <li key={`${social.platform}-${index}`}>
                  <a
                    href={social.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={platform.label}
                    onClick={isPreview ? (e: React.MouseEvent<HTMLAnchorElement>) => e.preventDefault() : undefined}
                    {...inertProps}
                  >
                    <Icon size={22} aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
        )}

        <ul className="lib-view-links">
          {(links || []).map((link) => (
            <li key={link.id}>
              <a
                className="lib-view-link"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => handleClick(e, link)}
                onAuxClick={(e) => handleAuxClick(e, link)}
                {...inertProps}
              >
                {link.thumbnailUrl ? (
                  <img className="lib-view-thumb" src={link.thumbnailUrl} alt="" width={32} height={32} loading="lazy" />
                ) : (
                  <span className="lib-view-thumb is-empty" aria-hidden="true" />
                )}
                <span className="lib-view-link-title">{link.title}</span>
                <IconExternalLink className="lib-view-link-icon" size={16} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>

        {showBranding && (
          <footer className="lib-view-footer">
            <a href="/?ref=linkinbio" {...inertProps} onClick={isPreview ? (e: React.MouseEvent<HTMLAnchorElement>) => e.preventDefault() : undefined}>
              {t('linkInBio.public.madeWith', 'Made with Sidecar')}
            </a>
          </footer>
        )}
      </Wrapper>
    </div>
  );
}

export default LinkInBioView;
