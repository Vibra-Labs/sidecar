import { Response } from 'express';

/**
 * Thrown when connecting an account would exceed the user's plan limit.
 * The message is written for end users and is safe to show them.
 */
export class PlanLimitError extends Error {
  readonly code = 'ACCOUNT_LIMIT_REACHED';

  constructor(message: string) {
    super(message);
    this.name = 'PlanLimitError';
    Object.setPrototypeOf(this, PlanLimitError.prototype);
  }
}

/**
 * Thrown when AI usage could not be verified (e.g. Firestore read failed).
 * Routes turn this into a 503 "try again" so a failed check never grants free quota.
 */
export class UsageCheckUnavailableError extends Error {
  readonly code = 'USAGE_CHECK_UNAVAILABLE';

  constructor(message: string = 'Could not verify your AI usage right now. Please try again in a moment.') {
    super(message);
    this.name = 'UsageCheckUnavailableError';
    Object.setPrototypeOf(this, UsageCheckUnavailableError.prototype);
  }
}

/**
 * Send the 503 "try again" response for a failed usage check.
 * Returns true if the error was a UsageCheckUnavailableError and a response was sent.
 */
export function sendUsageCheckUnavailable(res: Response, error: unknown): boolean {
  if (!(error instanceof UsageCheckUnavailableError)) return false;
  res.status(503).json({ code: error.code, message: error.message });
  return true;
}
