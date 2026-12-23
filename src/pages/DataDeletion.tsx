import React from 'react';
import SEO from '../components/SEO';
import ArticleLayout from '../components/ArticleLayout';

const PRIVACY_EMAIL = 'support@example.com';
const DELETION_MAILTO = `mailto:${PRIVACY_EMAIL}?subject=${encodeURIComponent('Delete my Sidecar data')}`;

const DataDeletion = (): JSX.Element => (
  <>
    <SEO
      title="Delete Your Data"
      description="How to delete your Sidecar account and the data we store, including data from connected Threads, Instagram, and Facebook accounts."
      url="/data-deletion"
    />
    <ArticleLayout
      title="Delete your data"
      lede="How to remove your Sidecar account and everything we store about you."
    >
      <section>
        <h2>What we store</h2>
        <ul>
          <li>Your account information (email, display name)</li>
          <li>Details of the social accounts you connect, and their access tokens</li>
          <li>Posts you publish or schedule through Sidecar, and their engagement metrics</li>
          <li>AI analysis results, AI-generated drafts and your brand voice settings</li>
          <li>Usage data such as AI usage counts</li>
        </ul>
      </section>

      <section>
        <h2>How to request deletion</h2>
        <ol>
          <li>
            Email <a href={DELETION_MAILTO}>{PRIVACY_EMAIL}</a> from the address you use for Sidecar,
            with the subject "Delete my Sidecar data".
          </li>
          <li>We may ask you to confirm the request so we know it came from you.</li>
          <li>We delete your account and data within 30 days and email you when it is done.</li>
        </ol>
      </section>

      <section>
        <h2>Only want to disconnect a social account?</h2>
        <p>
          Sign in, open <strong>Settings → Channels</strong> and remove the account. You can also revoke Sidecar's access from the platform itself (for example, in your Meta account's
          apps and websites settings).
        </p>
      </section>

      <section>
        <h2>Good to know</h2>
        <ul>
          <li>Deletion is permanent and cannot be undone.</li>
          <li>Scheduled posts are cancelled and will not be published.</li>
          <li>Posts already published on social networks stay there; delete them on each platform if you want them gone.</li>
          <li>If you have a paid plan, cancel it under Settings → Plan &amp; billing first so you are not charged again.</li>
        </ul>
      </section>
    </ArticleLayout>
  </>
);

export default DataDeletion;
