import { Router } from 'express';
import { FirestoreDAO } from '../dao/firestore';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { alertPaymentFailed } from '../services/slackAlerts';
import logger from '../utils/logger';

const TRIAL_PERIOD_DAYS = 7;

// Lazy load Stripe to avoid issues when not configured in local env
function isTestMode(req?: any): boolean {
  // Check if explicitly set to test mode via env var
  if (process.env.FUNCTIONS_EMULATOR === 'true' || process.env.STRIPE_MODE === 'test') {
    return true;
  }

  // Detect test mode based on request origin (dev site uses test Stripe)
  if (req) {
    const origin = req.headers.origin || req.headers.referer || '';
    if (origin.includes('sidecar-dev.web.app') || origin.includes('localhost')) {
      return true;
    }
  }

  return false;
}

function selectStripeSecretKey(req?: any): string {
  const test = process.env.TEST_STRIPE_SECRET_KEY;
  const prod = process.env.STRIPE_SECRET_KEY;
  const useTest = isTestMode(req) && !!test;
  const key = useTest ? test : prod;
  if (!key) throw new Error('Stripe not configured');
  return key as string;
}

function getStripe(req?: any) {
  const key = selectStripeSecretKey(req);
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Stripe = require('stripe');
  return new Stripe(key, { apiVersion: '2024-06-20' });
}

function getOrigin(req: any): string {
  // Prefer explicit Origin header, fallback to forwarded headers
  const origin = req.headers.origin;
  if (origin) return origin;
  const proto = (req.headers['x-forwarded-proto'] || 'https') as string;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
  return `${proto}://${host}`;
}

export function createBillingRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // POST /billing/create-checkout-session
  // Body: { product: 'monthly' | 'annual' | 'promo-monthly' | 'promo-annual' }
  router.post('/create-checkout-session', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      const { product } = req.body || {};

      logger.info('Create checkout session request:', {
        userId: user.uid,
        product,
        origin: req.headers.origin,
        isTest: isTestMode(req)
      });

      if (!product || !['monthly', 'annual', 'promo-monthly', 'promo-annual'].includes(product)) {
        res.status(400).json({ code: 'INVALID_PRODUCT', message: 'product must be monthly, annual, promo-monthly, or promo-annual' });
        return;
      }

      // Load all price IDs based on mode (test vs production)
      const STRIPE_PRICE_MONTHLY = isTestMode(req) ? process.env.STRIPE_TEST_PRICE_MONTHLY : process.env.STRIPE_PRICE_MONTHLY;
      const STRIPE_PRICE_ANNUAL = isTestMode(req) ? process.env.STRIPE_TEST_PRICE_ANNUAL : process.env.STRIPE_PRICE_ANNUAL;
      const STRIPE_PRICE_MONTHLY_PROMO = isTestMode(req) ? process.env.STRIPE_TEST_PRICE_MONTHLY_PROMO : process.env.STRIPE_PRICE_MONTHLY_PROMO;
      const STRIPE_PRICE_ANNUAL_PROMO = isTestMode(req) ? process.env.STRIPE_TEST_PRICE_ANNUAL_PROMO : process.env.STRIPE_PRICE_ANNUAL_PROMO;

      logger.info('Stripe price configuration:', {
        isTestMode: isTestMode(req),
        monthly: STRIPE_PRICE_MONTHLY,
        annual: STRIPE_PRICE_ANNUAL,
        monthlyPromo: STRIPE_PRICE_MONTHLY_PROMO,
        annualPromo: STRIPE_PRICE_ANNUAL_PROMO,
        selectedProduct: product
      });

      // Select the correct price ID based on product type
      let priceId: string | undefined;
      if (product === 'monthly') {
        priceId = STRIPE_PRICE_MONTHLY;
      } else if (product === 'annual') {
        priceId = STRIPE_PRICE_ANNUAL;
      } else if (product === 'promo-monthly') {
        priceId = STRIPE_PRICE_MONTHLY_PROMO;
      } else if (product === 'promo-annual') {
        priceId = STRIPE_PRICE_ANNUAL_PROMO;
      }

      if (!priceId) {
        logger.error(`Price ID not configured for product: ${product}`);
        res.status(500).json({ code: 'CONFIG_ERROR', message: `Price ID not configured for ${product}` });
        return;
      }

      const stripe = getStripe(req);
      const origin = getOrigin(req);

      // Ensure we have a customer ID for this user
      const userProfile = await dao.getUserProfile(user.uid);
      let customerId = (userProfile as any)?.stripeCustomerId;

      if (!customerId) {
        // Try to find existing customer by email first
        if (userProfile?.email) {
          const existingCustomers = await stripe.customers.list({
            email: userProfile.email,
            limit: 1
          });
          if (existingCustomers.data.length > 0) {
            customerId = existingCustomers.data[0].id;
            logger.info(`Found existing Stripe customer ${customerId} for user ${user.uid}`);
            await dao.updateUserProfile(user.uid, { stripeCustomerId: customerId });
          }
        }

        if (!customerId) {
          const customer = await stripe.customers.create({
            metadata: { firebaseUid: user.uid },
            // Use whatever email we may have stored
            email: userProfile?.email || undefined,
          });
          customerId = customer.id;
          await dao.updateUserProfile(user.uid, { stripeCustomerId: customerId });
        }
      }

      // Create checkout session
      // Support custom return path for different flows (e.g., plan selection vs upgrade page)
      const returnPath = req.body.returnPath || '/app/upgrade';
      // Sanitize return path to prevent open redirect
      const safePath = returnPath.startsWith('/app/') ? returnPath : '/app/upgrade';

      const isRegularProduct = product === 'monthly' || product === 'annual';
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: customerId,
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: `${origin}${safePath}?status=success`,
        cancel_url: `${origin}${safePath}?status=cancelled`,
        client_reference_id: user.uid,
        metadata: { firebaseUid: user.uid, product },
        // Free trial applies to regular plans only (not promo/intro pricing)
        ...(isRegularProduct ? { subscription_data: { trial_period_days: TRIAL_PERIOD_DAYS } } : {}),
      });

      res.json({ url: session.url });
    } catch (err: any) {
      logger.error('Create checkout session error:', {
        error: err,
        message: err?.message,
        stack: err?.stack,
        userId: (req as AuthenticatedRequest).user?.uid
      });
      await alertPaymentFailed({
        userId: (req as AuthenticatedRequest).user?.uid,
        error: `Checkout session creation failed: ${err?.message || 'Unknown error'}`,
        eventType: 'CHECKOUT_SESSION_ERROR',
      });
      res.status(500).json({ code: 'CHECKOUT_ERROR', message: err?.message || 'Failed to create session' });
    }
  });

  // GET /billing/portal - returns Billing Portal URL
  router.get('/portal', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      const stripe = getStripe(req);
      const origin = getOrigin(req);

      const userProfile = await dao.getUserProfile(user.uid);
      logger.info('Portal request user profile:', {
        uid: user.uid,
        email: userProfile?.email,
        hasCustomerId: !!(userProfile as any)?.stripeCustomerId
      });
      let customerId = (userProfile as any)?.stripeCustomerId;

      if (!customerId && userProfile?.email) {
        // Try to find existing customer by email
        const existingCustomers = await stripe.customers.list({
          email: userProfile.email,
          limit: 1
        });
        if (existingCustomers.data.length > 0) {
          customerId = existingCustomers.data[0].id;
          logger.info(`Found existing Stripe customer ${customerId} for user ${user.uid} (portal access)`);
          await dao.updateUserProfile(user.uid, { stripeCustomerId: customerId });
        } else {
          logger.info('No existing Stripe customer found for email:', userProfile.email);
        }
      } else {
        logger.info('Skipping email lookup - no email in profile');
      }

      if (!customerId) {
        logger.info(`No Stripe customer found for user ${user.uid}. Resetting subscription status to inactive.`);
        // Auto-downgrade: Fix the data inconsistency by marking subscription as inactive
        await dao.updateUserProfile(user.uid, {
          subscription: {
            status: 'inactive',
            plan: 'free'
          }
        });

        res.status(400).json({
          code: 'SUBSCRIPTION_RESET',
          message: 'Subscription record invalid. Your status has been reset to inactive. Please refresh the page.'
        });
        return;
      }

      const portalSession = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: `${origin}/app/upgrade`,
      });

      res.json({ url: portalSession.url });
    } catch (err: any) {
      logger.error('Create portal session error:', err);
      res.status(500).json({ code: 'PORTAL_ERROR', message: err?.message || 'Failed to create portal session' });
    }
  });

  // GET /billing/status - quick status for UI
  router.get('/status', requireAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      // effectiveUserId is the impersonated customer when an admin is impersonating
      const profile = await dao.getUserProfile(authReq.effectiveUserId || authReq.user.uid);
      const sub = profile?.subscription || null;
      res.json({ subscription: sub || { status: 'inactive' } });
    } catch (err: any) {
      logger.error('Billing status error:', err);
      res.status(500).json({ code: 'STATUS_ERROR', message: 'Failed to fetch status' });
    }
  });

  // GET /billing/sale-config - Get current sale configuration and prices
  router.get('/sale-config', async (req, res) => {
    try {
      // 1. Try to get from Firestore first (allows remote admin updates)
      let saleConfig = await dao.getConfigDoc('sale');

      // 2. Fallback to env vars if not in Firestore
      if (!saleConfig) {
        saleConfig = {
          name: process.env.SALE_NAME || '',
          endDate: process.env.SALE_END_DATE || '',
        };
      }

      // 3. Calculate active status
      const now = new Date();
      let isActive = false;

      if (saleConfig?.endDate) {
        const end = new Date(saleConfig.endDate);
        if (!isNaN(end.getTime()) && end > now) {
          isActive = true;
        }
      }

      // Also check if name is present (required for a sale)
      if (!saleConfig?.name) {
        isActive = false;
      }

      // 4. Fetch prices from Stripe
      const stripe = getStripe(req);
      const STRIPE_PRICE_MONTHLY = isTestMode(req) ? process.env.STRIPE_TEST_PRICE_MONTHLY : process.env.STRIPE_PRICE_MONTHLY;
      const STRIPE_PRICE_ANNUAL = isTestMode(req) ? process.env.STRIPE_TEST_PRICE_ANNUAL : process.env.STRIPE_PRICE_ANNUAL;
      const STRIPE_PRICE_MONTHLY_PROMO = isTestMode(req) ? process.env.STRIPE_TEST_PRICE_MONTHLY_PROMO : process.env.STRIPE_PRICE_MONTHLY_PROMO;
      const STRIPE_PRICE_ANNUAL_PROMO = isTestMode(req) ? process.env.STRIPE_TEST_PRICE_ANNUAL_PROMO : process.env.STRIPE_PRICE_ANNUAL_PROMO;

      const prices: any = {
        monthly: null,
        annual: null,
        monthlyPromo: null,
        annualPromo: null
      };

      // Helper to fetch price details
      const fetchPrice = async (priceId: string | undefined) => {
        if (!priceId) return null;
        try {
          const price = await stripe.prices.retrieve(priceId);
          return {
            id: price.id,
            amount: price.unit_amount ? price.unit_amount / 100 : 0, // Convert cents to dollars
            currency: price.currency
          };
        } catch (e) {
          logger.error(`Failed to fetch price ${priceId}:`, e);
          return null;
        }
      };

      // Fetch all prices in parallel
      const [monthly, annual, monthlyPromo, annualPromo] = await Promise.all([
        fetchPrice(STRIPE_PRICE_MONTHLY),
        fetchPrice(STRIPE_PRICE_ANNUAL),
        fetchPrice(STRIPE_PRICE_MONTHLY_PROMO),
        fetchPrice(STRIPE_PRICE_ANNUAL_PROMO)
      ]);

      prices.monthly = monthly;
      prices.annual = annual;
      prices.monthlyPromo = monthlyPromo;
      prices.annualPromo = annualPromo;

      res.json({
        name: saleConfig?.name || '',
        endDate: saleConfig?.endDate || '',
        isActive,
        prices
      });
    } catch (err: any) {
      logger.error('Sale config error:', err);
      // Fallback to empty/inactive on error
      res.json({ name: '', endDate: '', isActive: false, prices: {} });
    }
  });

  return router;
}
