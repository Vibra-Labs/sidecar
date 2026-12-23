import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import './PublicLayout.css';

const NAV_LINKS = [
  { label: 'Features', to: '/#features' },
  { label: 'Pricing', to: '/#pricing' },
  { label: 'Free tools', to: '/tools' },
  { label: 'Blog', to: '/blog' },
];

/**
 * Top bar shared by all public pages (landing, blog, tools, help, legal).
 * Shows "Open app" for signed-in visitors, otherwise "Sign in" + one primary "Start free".
 * On phones the section links hide; they are repeated in the footer.
 */
export interface PublicHeaderProps {
  onSignupClick?: React.MouseEventHandler<HTMLAnchorElement>;
}

const PublicHeader = ({ onSignupClick }: PublicHeaderProps): JSX.Element => {
  const { currentUser } = useAuth();

  return (
    <header className="lp-header">
      <div className="lp-wrap lp-header-inner">
        <Link to="/" className="lp-logo" aria-label="Sidecar home">
          <span className="lp-logo-mark" aria-hidden="true" />
          <span>Sidecar</span>
        </Link>

        <nav aria-label="Main" className="lp-nav">
          {NAV_LINKS.map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
        </nav>

        <span className="lp-spacer" />

        {currentUser ? (
          <Link to="/app/dashboard" className="sc-btn sc-btn-primary">
            Open app
          </Link>
        ) : (
          <>
            <Link to="/login" className="lp-signin">
              Sign in
            </Link>
            <Link to="/signup" className="sc-btn sc-btn-primary" onClick={onSignupClick}>
              Start free
            </Link>
          </>
        )}
      </div>
    </header>
  );
};

export default PublicHeader;
