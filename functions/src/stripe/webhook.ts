import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import { FirestoreDAO } from '../dao/firestore';
import { alertPaymentFailed } from '../services/slackAlerts';
import logger from '../utils/logger';

// Secrets
const stripeSecretKey = defineSecret('STRIPE_SECRET_KEY');
const stripeWebhookSecret = defineSecret('STRIPE_WEBHOOK_SECRET');
const testStripeSecretKey = defineSecret('TEST_STRIPE_SECRET_KEY');
const testStripeWebhookSecret = defineSecret('TEST_STRIPE_WEBHOOK_SECRET');
const slackAlertWebhookUrl = defineSecret('SLACK_ALERT_WEBHOOK_URL');

// Helper to get Stripe instance
function getStripe(apiKey: string) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Stripe = require('stripe');
  return new Stripe(apiKey, { apiVersion: '2024-06-20' });
}

// Initialize DAO for referral processing
function getDAO(): FirestoreDAO {
  return new FirestoreDAO(admin.firestore());
}

// Shared webhook handler logic
async function handleWebhook(req: any, res: any, stripe: any, webhookSecret: string, mode: 'production' | 'test') {
  // Stripe requires the raw body to validate the signature
  if (req.method !== 'POST') {
    res.status(405).send('Method Not Allowed');
    return;
  }

  const sig = req.headers['stripe-signature'];
  if (!sig) {
    res.status(400).send('Missing signature');
    return;
  }

  const buf = Buffer.from(req.rawBody);

  let event: any;
  try {
    event = stripe.webhooks.constructEvent(buf, sig.toString(), webhookSecret);
  } catch (err: any) {
    logger.error('Webhook signature verification failed:', err?.message);
    await alertPaymentFailed({
      error: `Stripe webhook signature verification failed: ${err?.message}`,
      eventType: 'SIGNATURE_VERIFICATION_FAILED',
    });
    res.status(400).send(`Webhook Error: ${err.message}`);
    return;
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const firebaseUid = session.client_reference_id || session.metadata?.firebaseUid;
        const product = session.metadata?.product;
        const customerId = session.customer as string;
        if (firebaseUid) {
          // Always store the customerId for portal access
          await admin.firestore().collection('users').doc(firebaseUid).set({
            stripeCustomerId: customerId,
          }, { merge: true });

          if (session.mode === 'subscription' && session.subscription) {
            // Fetch subscription to get period end
            const sub = await stripe.subscriptions.retrieve(session.subscription as string);
            // If this was the intro product, create a subscription schedule to switch to monthly after 1 week
            if (product === 'intro') {
              try {
                const priceMonthly = (mode === 'test' ? process.env.STRIPE_TEST_PRICE_MONTHLY : process.env.STRIPE_PRICE_MONTHLY) as string;
                const priceWeekly = (mode === 'test' ? process.env.STRIPE_TEST_PRICE_INTRO_WEEKLY : process.env.STRIPE_PRICE_INTRO_WEEKLY) as string;
                if (priceMonthly && priceWeekly) {
                  await stripe.subscriptionSchedules.create({
                    from_subscription: sub.id,
                    phases: [
                      { items: [{ price: priceWeekly }], iterations: 1 },
                      { items: [{ price: priceMonthly }] },
                    ],
                  });
                }
                // Mark intro as used
                await admin.firestore().collection('users').doc(firebaseUid).set({ introUsed: true }, { merge: true });
              } catch (scheduleErr) {
                logger.error('Failed to create subscription schedule for intro:', scheduleErr);
              }
            }

            // If this was the monthly promo product, create subscription schedule to switch to regular after 1 month
            if (product === 'promo-monthly') {
              try {
                const priceRegular = (mode === 'test' ? process.env.STRIPE_TEST_PRICE_MONTHLY : process.env.STRIPE_PRICE_MONTHLY) as string;
                const pricePromo = (mode === 'test' ? process.env.STRIPE_TEST_PRICE_MONTHLY_PROMO : process.env.STRIPE_PRICE_MONTHLY_PROMO) as string;

                if (priceRegular && pricePromo) {
                  await stripe.subscriptionSchedules.create({
                    from_subscription: sub.id,
                    phases: [
                      { items: [{ price: pricePromo }], iterations: 1 }, // 1 month at $8
                      { items: [{ price: priceRegular }] }, // Then $15/month ongoing
                    ],
                  });
                  logger.info(`✅ Created monthly promo → regular subscription schedule for user ${firebaseUid}`);
                } else {
                  logger.error('❌ Monthly promo schedule prices not configured:', { priceRegular, pricePromo });
                }
              } catch (scheduleErr) {
                logger.error('Failed to create subscription schedule for monthly promo:', scheduleErr);
              }
            }

            // If this was the annual promo product, create subscription schedule to switch to regular after 1 year
            if (product === 'promo-annual') {
              try {
                const priceRegular = (mode === 'test' ? process.env.STRIPE_TEST_PRICE_ANNUAL : process.env.STRIPE_PRICE_ANNUAL) as string;
                const pricePromo = (mode === 'test' ? process.env.STRIPE_TEST_PRICE_ANNUAL_PROMO : process.env.STRIPE_PRICE_ANNUAL_PROMO) as string;

                if (priceRegular && pricePromo) {
                  await stripe.subscriptionSchedules.create({
                    from_subscription: sub.id,
                    phases: [
                      { items: [{ price: pricePromo }], iterations: 1 }, // 1 year at $79.99
                      { items: [{ price: priceRegular }] }, // Then $140/year ongoing
                    ],
                  });
                  logger.info(`✅ Created annual promo → regular subscription schedule for user ${firebaseUid}`);
                } else {
                  logger.error('❌ Annual promo schedule prices not configured:', { priceRegular, pricePromo });
                }
              } catch (scheduleErr) {
                logger.error('Failed to create subscription schedule for annual promo:', scheduleErr);
              }
            }

            const subscriptionData: Record<string, unknown> = {
              plan: 'professional',
              status: sub.status === 'active' || sub.status === 'trialing' ? 'active' : sub.status,
              priceId: sub.items.data[0]?.price?.id,
              subscriptionId: sub.id,
            };
            // Only add period dates if they're valid numbers
            if (typeof sub.current_period_start === 'number') {
              subscriptionData.currentPeriodStart = new Date(sub.current_period_start * 1000);
            }
            if (typeof sub.current_period_end === 'number') {
              subscriptionData.currentPeriodEnd = new Date(sub.current_period_end * 1000);
            }
            await admin.firestore().collection('users').doc(firebaseUid).set({
              subscription: subscriptionData,
            }, { merge: true });

            // ============================================
            // REFERRAL PROCESSING - Record referral on checkout
            // ============================================
            try {
              const dao = getDAO();
              const pendingReferralCode = await dao.getPendingReferralCode(firebaseUid);

              if (pendingReferralCode) {
                const validation = await dao.validateReferralCode(pendingReferralCode);

                if (validation.valid && validation.referrerId && validation.referrerId !== firebaseUid) {
                  // Determine plan type from product metadata or price
                  const planType: 'monthly' | 'annual' = (product?.includes('annual') || sub.items.data[0]?.price?.recurring?.interval === 'year')
                    ? 'annual'
                    : 'monthly';

                  // Get payment method fingerprint for duplicate detection (safeguard #3)
                  let paymentFingerprint: string | undefined;
                  try {
                    const paymentIntent = await stripe.paymentIntents.retrieve(session.payment_intent);
                    if (paymentIntent.payment_method) {
                      const paymentMethod = await stripe.paymentMethods.retrieve(paymentIntent.payment_method);
                      paymentFingerprint = paymentMethod.card?.fingerprint;
                    }
                  } catch (pmErr) {
                    logger.info('[Referral] Could not get payment method fingerprint:', pmErr);
                  }

                  // Record the referral (status: pending until first invoice.paid)
                  await dao.recordReferral(
                    validation.referrerId,
                    firebaseUid,
                    pendingReferralCode,
                    planType,
                    paymentFingerprint
                  );

                  // Clear the pending referral code
                  await dao.clearPendingReferralCode(firebaseUid);

                  logger.info(`[Referral] Recorded: ${firebaseUid} referred by ${validation.referrerId}, plan: ${planType}`);
                }
              }
            } catch (refErr) {
              logger.error('[Referral] Error processing referral on checkout:', refErr);
              // Don't fail the webhook for referral errors
            }
          }
        }
        break;
      }

      case 'customer.subscription.updated':
      case 'customer.subscription.created': {
        const sub = event.data.object;
        const customerId = sub.customer as string;
        // Find user by customer ID
        const snap = await admin.firestore().collection('users').where('stripeCustomerId', '==', customerId).limit(1).get();
        if (!snap.empty) {
          const doc = snap.docs[0];
          const subData: Record<string, unknown> = {
            plan: 'professional',
            status: sub.status === 'active' || sub.status === 'trialing' ? 'active' : sub.status,
            priceId: sub.items.data[0]?.price?.id,
            subscriptionId: sub.id,
          };
          // Only add period dates if they're valid numbers
          if (typeof sub.current_period_start === 'number') {
            subData.currentPeriodStart = new Date(sub.current_period_start * 1000);
          }
          if (typeof sub.current_period_end === 'number') {
            subData.currentPeriodEnd = new Date(sub.current_period_end * 1000);
          }
          await doc.ref.set({ subscription: subData }, { merge: true });
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const sub = event.data.object;
        const customerId = sub.customer as string;
        const snap = await admin.firestore().collection('users').where('stripeCustomerId', '==', customerId).limit(1).get();
        if (!snap.empty) {
          const doc = snap.docs[0];
          await doc.ref.set({
            subscription: {
              plan: 'professional',
              status: 'canceled',
              subscriptionId: sub.id,
            },
          }, { merge: true });
        }
        break;
      }

      // ============================================
      // REFERRAL: Mark qualified after first billing cycle (safeguard #1)
      // ============================================
      case 'invoice.paid': {
        const invoice = event.data.object;
        const customerId = invoice.customer as string;

        // Find the user by customer ID
        const userSnap = await admin.firestore().collection('users').where('stripeCustomerId', '==', customerId).limit(1).get();

        if (!userSnap.empty) {
          const userId = userSnap.docs[0].id;

          // Check if this is the first successful payment (billing_reason: 'subscription_create' or first invoice)
          // We process on every invoice.paid but markReferralQualified only acts on 'pending' referrals
          try {
            const dao = getDAO();
            await dao.markReferralQualified(userId);
            logger.info(`[Referral] Processed invoice.paid for user ${userId}`);
          } catch (refErr) {
            logger.error('[Referral] Error processing invoice.paid:', refErr);
            // Don't fail the webhook for referral errors
          }
        }
        break;
      }

      // ============================================
      // REFERRAL: Handle refunds/chargebacks (safeguard #8)
      // ============================================
      case 'charge.refunded':
      case 'charge.dispute.created': {
        const charge = event.data.object;
        const customerId = charge.customer as string;

        if (customerId) {
          const userSnap = await admin.firestore().collection('users').where('stripeCustomerId', '==', customerId).limit(1).get();

          if (!userSnap.empty) {
            const userId = userSnap.docs[0].id;
            logger.info(`[Referral] Refund/dispute detected for user ${userId}, checking referral status`);

            try {
              const dao = getDAO();
              await dao.handleReferralRefund(userId, event.type);
            } catch (refErr) {
              logger.error('[Referral] Error handling refund/dispute:', refErr);
            }
          }
        }
        break;
      }

      default:
        // No-op for other events
        break;
    }

    res.json({ received: true });
  } catch (err) {
    logger.error(`Webhook handler error (${mode}):`, err);
    await alertPaymentFailed({
      error: `Stripe webhook handler error (${mode}): ${String(err)}`,
      eventType: event?.type || 'UNKNOWN_EVENT',
    });
    res.status(500).send('Webhook handler error');
  }
}

// Production webhook - uses production Stripe secrets
export const stripeWebhook = onRequest({
  timeoutSeconds: 30,
  memory: '256MiB',
  secrets: [stripeSecretKey, stripeWebhookSecret, slackAlertWebhookUrl],
}, async (req, res) => {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    logger.error('STRIPE_WEBHOOK_SECRET not configured');
    res.status(500).send('Webhook not configured');
    return;
  }

  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) {
    logger.error('STRIPE_SECRET_KEY not configured');
    res.status(500).send('Stripe not configured');
    return;
  }

  const stripe = getStripe(apiKey);
  await handleWebhook(req, res, stripe, webhookSecret, 'production');
});

// Test webhook - uses test Stripe secrets
// Using custom function name with dash to get URL: https://stripewebhook-test-xxx.run.app
export const stripewebhooktest = onRequest({
  timeoutSeconds: 30,
  memory: '256MiB',
  secrets: [testStripeSecretKey, testStripeWebhookSecret, slackAlertWebhookUrl],
  // Set custom function name with dash
  invoker: 'public',
}, async (req, res) => {
  const webhookSecret = process.env.TEST_STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    logger.error('TEST_STRIPE_WEBHOOK_SECRET not configured');
    res.status(500).send('Test webhook not configured');
    return;
  }

  const apiKey = process.env.TEST_STRIPE_SECRET_KEY;
  if (!apiKey) {
    logger.error('TEST_STRIPE_SECRET_KEY not configured');
    res.status(500).send('Test Stripe not configured');
    return;
  }

  const stripe = getStripe(apiKey);
  await handleWebhook(req, res, stripe, webhookSecret, 'test');
});
