import { Router } from 'express';
import { FirestoreDAO } from '../dao/firestore';
import { createRateLimit, ipKeyGenerator } from '../middleware/rateLimiter';
import { sendLeadMagnetEmail } from '../services/emailService';
import logger from '../utils/logger';

// Rate limit for lead capture: 20 requests per hour per IP (prevent abuse while allowing legitimate retries)
const leadCaptureRateLimit = createRateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 20,
    keyGenerator: ipKeyGenerator,
    message: 'Too many requests. Please try again later.'
});

export function createPublicToolsRoutes(dao: FirestoreDAO): Router {
    const router = Router();

    // POST /lead-capture - Public endpoint to capture leads and send lead magnet
    router.post('/lead-capture', leadCaptureRateLimit, async (req, res): Promise<void> => {
        try {
            const { email, source = 'exit_intent' } = req.body;

            // Validate email
            if (!email || typeof email !== 'string') {
                res.status(400).json({
                    code: 'INVALID_INPUT',
                    message: 'Email is required'
                });
                return;
            }

            // Basic email validation
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email)) {
                res.status(400).json({
                    code: 'INVALID_EMAIL',
                    message: 'Please enter a valid email address'
                });
                return;
            }

            // Normalize email
            const normalizedEmail = email.toLowerCase().trim();

            // Check if already captured (dedup) via DAO
            const existingLead = await dao.getLeadByEmail(normalizedEmail);

            if (existingLead) {
                // Already captured - still return success but don't send duplicate email
                res.json({
                    success: true,
                    message: 'Success! Check your inbox.',
                    alreadyCaptured: true
                });
                return;
            }

            // Store lead in Firestore via DAO
            const leadId = await dao.captureLead({
                email: normalizedEmail,
                tool: source,
                capturedAt: new Date(),
                metadata: {
                    leadMagnet: 'social_media_success_kit',
                    emailSent: false,
                    convertedToUser: false,
                }
            });

            // Initialize email service if not already done
            // Note: RESEND_API_KEY is available at runtime as an environment variable
            if (process.env.RESEND_API_KEY) {
                const { initializeEmailService } = await import('../services/emailService');
                initializeEmailService(process.env.RESEND_API_KEY);
            }

            // Send lead magnet email
            const emailResult = await sendLeadMagnetEmail(normalizedEmail);

            // Update lead with email status via DAO
            await dao.getDocRef(`leads/${leadId}`).update({
                emailSent: emailResult.success,
                emailSentAt: emailResult.success ? new Date() : null,
                emailError: emailResult.error || null,
            });

            if (!emailResult.success) {
                logger.error('Failed to send lead magnet email:', emailResult.error);
                // Still return success to user - we captured the lead
            }

            // Log for analytics
            logger.info(`[LeadCapture] New lead captured: ${normalizedEmail.split('@')[1]} from ${source}`);

            res.json({
                success: true,
                message: 'Success! Check your inbox for your Social Media Success Kit.'
            });

        } catch (error: any) {
            logger.error('Lead capture error:', error);
            res.status(500).json({
                code: 'CAPTURE_FAILED',
                message: 'Something went wrong. Please try again.'
            });
        }
    });

    return router;
}
