import React from 'react';
import { Link } from 'react-router-dom';
import { IconBrandFacebook, IconBrandInstagram, IconBrandThreads } from '@tabler/icons-react';
import './PublicLayout.css';

const FOOTER_LINKS = [
  { label: 'Blog', to: '/blog' },
  { label: 'Free tools', to: '/tools' },
  { label: 'Help center', to: '/help' },
  { label: 'Privacy', to: '/privacy' },
  { label: 'Terms', to: '/terms' },
  { label: 'Data deletion', to: '/data-deletion' },
];

const SOCIAL_LINKS = [
  { label: 'Sidecar on Instagram', href: 'https://www.instagram.com/sidecar_bz', icon: IconBrandInstagram },
  { label: 'Sidecar on Threads', href: 'https://www.threads.net/@sidecar_bz', icon: IconBrandThreads },
  { label: 'Sidecar on Facebook', href: 'https://www.facebook.com/profile.php?id=61584214330851', icon: IconBrandFacebook },
];

/** Footer shared by all public pages. */
const PublicFooter = (): JSX.Element => (
  <footer className="lp-footer">
    <div className="lp-wrap lp-footer-inner">
      <span className="lp-footer-logo">
        <span className="lp-logo-mark" aria-hidden="true" />
        Sidecar
      </span>
      <nav aria-label="Footer">
        {FOOTER_LINKS.map((link) => (
          <Link key={link.to} to={link.to}>
            {link.label}
          </Link>
        ))}
        <a href="mailto:support@example.com">Contact</a>
      </nav>
      <span className="lp-spacer" />
      <span className="lp-social">
        {SOCIAL_LINKS.map(({ label, href, icon: Icon }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
            <Icon size={18} aria-hidden="true" />
          </a>
        ))}
      </span>
      <span className="lp-copy">© {new Date().getFullYear()} Sidecar</span>
    </div>
  </footer>
);

export default PublicFooter;
