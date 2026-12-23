import React from 'react';
import { Helmet } from 'react-helmet-async';
import ArticleLayout from '../components/ArticleLayout';

const PrivacyPolicy = (): JSX.Element => {
  return (
    <>
      <Helmet>
        <title>Privacy Policy - Sidecar</title>
        <meta name="description" content="Privacy Policy for Sidecar - AI-powered automation and analytics platform for Threads creators" />
      </Helmet>

      <ArticleLayout title="Privacy Policy" meta="Last updated November 05, 2025">
        {/* Introduction */}
        <p>
          This Privacy Notice for Your Company ("we," "us," or "our"), describes how and why we might access,
          collect, store, use, and/or share ("process") your personal information when you use our services ("Services"),
          including when you:
        </p>

        <ul>
          <li>
            Visit our website at <a href="https://sidecar.bz" target="_blank" rel="noopener noreferrer">https://sidecar.bz</a> or
            any website of ours that links to this Privacy Notice
          </li>
          <li>
            Use Sidecar. Sidecar is an AI-powered automation and analytics platform built for Threads creators, brands,
            and agencies. It helps users create, schedule, and analyze posts using advanced insights, performance metrics,
            and intelligent recommendations.
          </li>
          <li>
            Engage with us in other related ways, including any sales, marketing, or events
          </li>
        </ul>

        {/* Summary of Key Points */}
        <section>
          <h2>Summary of Key Points</h2>
          <p>
            This summary provides key points from our Privacy Notice, but you can find out more details about any of
            these topics by using our sections below.
          </p>
          <ul>
            <li>
              <strong>What personal information do we process?</strong> When you visit, use, or navigate our Services,
              we may process personal information depending on how you interact with us and the Services, the choices you
              make, and the products and features you use.
            </li>
            <li>
              <strong>Do we process any sensitive personal information?</strong> Some of the information may be considered
              "special" or "sensitive" in certain jurisdictions, such as racial or ethnic origins, sexual orientation, and
              religious beliefs. We do not process sensitive personal information.
            </li>
            <li>
              <strong>Do we collect any information from third parties?</strong> We do not collect any information from
              third parties.
            </li>
            <li>
              <strong>How do we process your information?</strong> We process your information to provide, improve, and
              administer our Services, communicate with you, for security and fraud prevention, and to comply with law.
              We may also process your information for other purposes with your consent.
            </li>
            <li>
              <strong>In what situations and with which parties do we share personal information?</strong> We may share
              information in specific situations and with specific third parties.
            </li>
            <li>
              <strong>How do we keep your information safe?</strong> We have adequate organizational and technical processes
              and procedures in place to protect your personal information.
            </li>
            <li>
              <strong>What are your rights?</strong> Depending on where you are located, the applicable privacy law may mean
              you have certain rights regarding your personal information.
            </li>
            <li>
              <strong>How do you exercise your rights?</strong> The easiest way to exercise your rights is by submitting a
              data subject access request or by contacting us.
            </li>
          </ul>
        </section>

        {/* Section 1 */}
        <section>
          <h2>1. What Information Do We Collect?</h2>
          <p><strong>Personal information you disclose to us:</strong></p>
          <p>
            We collect personal information that you voluntarily provide to us when you register on the Services, express
            an interest in obtaining information about us or our products, or otherwise contact us.
          </p>
          <p>Collected data may include:</p>
          <ul>
            <li>Email addresses</li>
            <li>Usernames</li>
            <li>Names</li>
            <li>Social media handles</li>
            <li>Social media posts</li>
          </ul>
          <p>
            <strong>Payment Data:</strong> We may collect data necessary to process your payment via Stripe.
          </p>
          <p>
            <strong>Social Media Login Data:</strong> When using a social login, we may collect certain profile information
            (name, email, profile picture, etc.) from that platform.
          </p>
          <p><strong>Information automatically collected:</strong></p>
          <p>
            We automatically collect technical and usage information such as IP address, browser and device characteristics,
            system logs, and crash data for security and analytics purposes.
          </p>
        </section>

        {/* Section 2 */}
        <section>
          <h2>2. How Do We Process Your Information?</h2>
          <p>
            We process your personal information to provide, improve, and administer our Services, communicate with you,
            ensure security and fraud prevention, and comply with laws.
          </p>
          <p>Purposes include:</p>
          <ul>
            <li>Account creation and authentication</li>
            <li>Security and fraud prevention</li>
            <li>Providing and managing services</li>
            <li>Responding to inquiries</li>
          </ul>
        </section>

        {/* Section 3 */}
        <section>
          <h2>3. What Legal Bases Do We Rely On To Process Your Information?</h2>
          <p>
            We only process personal information when we have a valid legal basis to do so, such as consent, legal
            obligations, or legitimate interests.
          </p>
          <p>For EU/UK residents, processing may rely on:</p>
          <ul>
            <li>Consent</li>
            <li>Legal Obligations</li>
            <li>Vital Interests</li>
          </ul>
          <p>For Canadian residents, processing requires express or implied consent.</p>
        </section>

        {/* Section 4 */}
        <section>
          <h2>4. When and With Whom Do We Share Your Personal Information?</h2>
          <p>We may share information in specific situations, such as:</p>
          <ul>
            <li>
              <strong>Business Transfers:</strong> During a merger, sale, or acquisition.
            </li>
          </ul>
        </section>

        {/* Section 5 */}
        <section>
          <h2>5. Do We Use Cookies and Other Tracking Technologies?</h2>
          <p>
            Yes. We use cookies and similar tracking technologies (like beacons and pixels) to operate and improve our
            Services, track analytics, and personalize experiences. You may adjust your browser settings to control cookies.
          </p>
          <p>
            We may use Google Analytics for tracking and analytics. For more information, see the{' '}
            <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google Privacy & Terms</a> page.
          </p>
        </section>

        {/* Section 6 */}
        <section>
          <h2>6. Do We Offer Artificial Intelligence-Based Products?</h2>
          <p>
            Yes. Sidecar offers AI-powered tools for content analysis, automation, and recommendations. These tools may
            process your input data to generate insights, but all information is handled under this Privacy Notice.
          </p>
          <p>Our AI tools include:</p>
          <ul>
            <li>Text analysis</li>
            <li>Image analysis</li>
            <li>AI automation and insights</li>
          </ul>
        </section>

        {/* Section 7 */}
        <section>
          <h2>7. How Do We Handle Your Social Logins?</h2>
          <p>
            If you register or log in using a social media account (e.g., Threads, X, Facebook), we may access information
            such as your name, email address, and profile picture. We only use this information for account setup and authentication.
          </p>
        </section>

        {/* Section 8 */}
        <section>
          <h2>8. How Long Do We Keep Your Information?</h2>
          <p>
            We retain your information only as long as necessary for legitimate business purposes or as required by law.
          </p>
        </section>

        {/* Section 9 */}
        <section>
          <h2>9. How Do We Keep Your Information Safe?</h2>
          <p>
            We use organizational and technical security measures to protect your data. While no system is 100% secure,
            we take steps to reduce the risk of unauthorized access or misuse.
          </p>
        </section>

        {/* Section 10 */}
        <section>
          <h2>10. Do We Collect Information From Minors?</h2>
          <p>
            We do not knowingly collect data from or market to individuals under 18 years of age.
          </p>
        </section>

        {/* Section 11 */}
        <section>
          <h2>11. What Are Your Privacy Rights?</h2>
          <p>Depending on your location, you may have rights such as:</p>
          <ul>
            <li>Accessing your data</li>
            <li>Requesting corrections</li>
            <li>Requesting deletion</li>
            <li>Objecting to processing</li>
            <li>Withdrawing consent</li>
          </ul>
        </section>

        {/* Section 12 */}
        <section>
          <h2>12. Controls for Do-Not-Track Features</h2>
          <p>
            We currently do not respond to DNT signals, as no uniform technology standard exists for recognizing or
            responding to these.
          </p>
        </section>

        {/* Section 13 */}
        <section>
          <h2>13. Do United States Residents Have Specific Privacy Rights?</h2>
          <p>
            Residents of states including California, Colorado, Florida, and others may have rights such as:
          </p>
          <ul>
            <li>Knowing what data is collected and how it's used</li>
            <li>Requesting copies or deletion</li>
            <li>Opting out of data sales or targeted advertising</li>
          </ul>
          <p>
            We have not sold or shared personal data with third parties for commercial purposes in the last 12 months.
          </p>
        </section>

        {/* Section 14 */}
        <section>
          <h2>14. Do We Make Updates To This Notice?</h2>
          <p>
            Yes. We will update this policy as necessary to remain compliant with applicable laws. The revised date at
            the top of this page reflects the latest version.
          </p>
        </section>

        {/* Section 15 */}
        <section>
          <h2>15. How Can You Contact Us About This Notice?</h2>
          <p>You can reach us at:</p>
          <p>
            Your Company<br />
            Your Address<br />
            Email: <a href="mailto:support@example.com">support@example.com</a>
          </p>
        </section>

        {/* Section 16 */}
        <section>
          <h2>16. How Can You Review, Update, or Delete The Data We Collect From You?</h2>
          <p>
            You may review, update, or delete your personal information by submitting a data subject access request or
            contacting us directly at the above email.
          </p>
        </section>
      </ArticleLayout>
    </>
  );
};

export default PrivacyPolicy;
