/**
 * Terms of Service page.
 *
 * LEGAL REVIEW REQUIRED: this is a standard SaaS terms template drafted by
 * engineering. Have counsel review before relying on it.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import SEO from '../components/SEO';
import ArticleLayout from '../components/ArticleLayout';
import { GUARANTEE_DAYS } from '../config/pricing';

const LAST_UPDATED = 'September 11, 2026';
const COMPANY_NAME = 'Your Company';
const CONTACT_EMAIL = 'support@example.com';

const Terms = (): JSX.Element => {
  return (
    <>
      <SEO
        title="Terms of Service"
        description="Terms of Service for Sidecar - social media scheduling, AI content ideas, and analytics for Threads, Instagram, Facebook, Bluesky, and Mastodon."
        url="/terms"
      />

      <ArticleLayout title="Terms of Service" meta={`Last updated ${LAST_UPDATED}`}>
        <p>
          These Terms of Service ("Terms") govern your use of Sidecar (the "Service"), operated by{' '}
          {COMPANY_NAME} ("we", "us", or "our"). By creating an account or using the Service you agree to these
          Terms and to our <Link to="/privacy">Privacy Policy</Link>.
        </p>

        <section>
          <h2>1. Acceptance of Terms</h2>
          <p>
            You must be at least 18 years old, or the age of majority in your jurisdiction, to use the Service.
            If you use the Service on behalf of an organization, you represent that you have authority to bind
            that organization to these Terms. We may update these Terms from time to time; continued use after
            changes take effect constitutes acceptance of the revised Terms.
          </p>
        </section>

        <section>
          <h2>2. Your Account</h2>
          <p>
            You are responsible for maintaining the confidentiality of your login credentials and for all
            activity that occurs under your account. You agree to:
          </p>
          <ul>
            <li>Provide accurate and current registration information.</li>
            <li>Notify us promptly of any unauthorized use of your account.</li>
            <li>Not share your account or transfer it to another person.</li>
          </ul>
        </section>

        <section>
          <h2>3. Acceptable Use</h2>
          <p>You agree not to use the Service to:</p>
          <ul>
            <li>Post content that is unlawful, harassing, defamatory, or infringes others' rights.</li>
            <li>Send spam, engage in artificial engagement, or violate the rules of any connected platform.</li>
            <li>Probe, scan, or interfere with the security or performance of the Service.</li>
            <li>Resell or sublicense the Service without our written permission.</li>
          </ul>
          <p>
            You retain ownership of the content you create and publish through Sidecar. You grant us a limited
            license to store, process, and transmit that content solely to provide the Service.
          </p>
        </section>

        <section>
          <h2>4. Subscriptions and Money-Back Guarantee</h2>
          <p>
            Sidecar offers a free plan and paid subscription plans billed monthly or annually. Paid plans renew
            automatically until cancelled. You can cancel at any time from your billing settings; cancellation
            takes effect at the end of the current billing period.
          </p>
          <p>
            <strong>{GUARANTEE_DAYS}-day money-back guarantee:</strong> if you are not satisfied with a paid plan,
            contact us within {GUARANTEE_DAYS} days of your first payment and we will issue a full refund.
            Refund requests after that window are handled at our discretion.
          </p>
          <p>
            We may change plan prices or features with reasonable notice. Price changes apply at your next
            renewal after the notice period.
          </p>
        </section>

        <section>
          <h2>5. Third-Party Platforms</h2>
          <p>
            Sidecar connects to third-party platforms such as Threads, Instagram, Facebook, Bluesky, Mastodon,
            and Telegram. Your use of those platforms is governed by their own terms and policies. We are not
            responsible for changes to their APIs, outages, or actions they take against your accounts. You
            authorize us to act on your behalf with those platforms only to the extent needed to provide the
            features you use.
          </p>
        </section>

        <section>
          <h2>6. Termination</h2>
          <p>
            You may delete your account at any time. We may suspend or terminate your access if you breach
            these Terms, if required by law, or if continuing to provide the Service becomes impractical.
            Upon termination your right to use the Service ends and we may delete your data in accordance with
            our Privacy Policy.
          </p>
        </section>

        <section>
          <h2>7. Disclaimer and Limitation of Liability</h2>
          <p>
            The Service is provided "as is" and "as available" without warranties of any kind, express or
            implied. AI-generated content and analytics are suggestions only; you are responsible for
            reviewing anything you publish.
          </p>
          <p>
            To the maximum extent permitted by law, {COMPANY_NAME} will not be liable for any indirect,
            incidental, or consequential damages, and our total liability for any claim will not exceed the
            amount you paid us in the twelve months preceding the claim.
          </p>
        </section>

        <section>
          <h2>8. Contact</h2>
          <p>
            Questions about these Terms? Email us at{' '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        </section>
      </ArticleLayout>
    </>
  );
};

export default Terms;
