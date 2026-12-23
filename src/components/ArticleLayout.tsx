import React from 'react';
import { Link } from 'react-router-dom';
import { IconArrowLeft } from '@tabler/icons-react';
import PublicHeader from './landing/PublicHeader';
import PublicFooter from './landing/PublicFooter';
import './ArticleLayout.css';

const CTA_TEXT =
  'Sidecar schedules your posts across Threads, Instagram, Facebook, Bluesky, Mastodon, and Telegram, ' +
  'drafts posts with AI in your brand voice, and shows which posts perform best.';

/** Shell for public content pages: shared header and footer on the warm page background. */
export interface PublicPageProps {
  children: React.ReactNode;
}

export function PublicPage({ children }: PublicPageProps): JSX.Element {
  return (
    <div className="ar-page">
      <PublicHeader />
      <main>{children}</main>
      <PublicFooter />
    </div>
  );
}

/** Closing "Start free" card, in the landing page style. */
export interface SignupCtaProps {
  title: React.ReactNode;
  text?: React.ReactNode;
}

export function SignupCta({ title, text = CTA_TEXT }: SignupCtaProps): JSX.Element {
  return (
    <section className="ar-cta" aria-labelledby="ar-cta-title">
      <div className="ar-cta-block" aria-hidden="true" />
      <div className="ar-cta-copy">
        <h2 id="ar-cta-title" className="ar-cta-title">{title}</h2>
        <p className="ar-cta-sub">{text}</p>
      </div>
      <Link to="/signup" className="sc-btn sc-btn-primary sc-btn-lg">
        Start free
      </Link>
    </section>
  );
}

/**
 * Reading layout for blog articles, help articles and legal pages:
 * a ~720px column with title, lede and meta line, styled body content,
 * an optional block after the body (`end`) and an optional signup card (`ctaTitle`).
 * Pass `aside` to show a side navigation column (stacks below the article on small screens).
 */
export interface ArticleBackLink {
  to: string;
  label: React.ReactNode;
}

export interface ArticleLayoutProps {
  back?: ArticleBackLink | null;
  title?: React.ReactNode;
  lede?: React.ReactNode;
  meta?: React.ReactNode;
  aside?: React.ReactNode;
  end?: React.ReactNode;
  ctaTitle?: React.ReactNode;
  children?: React.ReactNode;
}

const ArticleLayout = ({ back, title, lede, meta, aside, end, ctaTitle, children }: ArticleLayoutProps): JSX.Element => {
  const article = (
    <article className="ar-article">
      {back && (
        <Link to={back.to} className="ar-back">
          <IconArrowLeft size={16} aria-hidden="true" />
          {back.label}
        </Link>
      )}
      {title && (
        <header className="ar-head">
          <h1 className="ar-h1">{title}</h1>
          {lede && <p className="ar-lede">{lede}</p>}
          {meta && <p className="ar-meta">{meta}</p>}
        </header>
      )}
      <div className="ar-body">{children}</div>
      {end}
      {ctaTitle && <SignupCta title={ctaTitle} />}
    </article>
  );

  return (
    <PublicPage>
      {aside ? (
        <div className="ar-shell">
          {article}
          {aside}
        </div>
      ) : (
        <div className="ar-wrap">{article}</div>
      )}
    </PublicPage>
  );
};

export default ArticleLayout;
