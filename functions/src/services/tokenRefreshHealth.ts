import type { FirestoreDAO } from '../dao/firestore';
import logger from '../utils/logger';

export interface TokenRefreshStats {
  threadsChecked: number;
  threadsRefreshed: number;
  threadsFailed: number;
  instagramChecked: number;
  instagramRefreshed: number;
  instagramFailed: number;
}

/**
 * Tokens that already expired fall outside the "expiring soon" window, so nothing
 * would ever tell the user. Flag their accounts so the app can ask for a reconnect.
 */
export async function flagExpiredAccounts(
  dao: FirestoreDAO,
  tokenCollection: string,
  accountCollection: string
): Promise<number> {
  const expiredTokens = await dao.queryExpiringTokens(tokenCollection, new Date(), new Date(0));
  let flagged = 0;

  for (const tokenDoc of expiredTokens) {
    const userId = tokenDoc.ref.parent.parent?.id;
    if (!userId) continue;

    try {
      await dao.markAccountNeedsReauth(userId, accountCollection, tokenDoc.id, 'Token expired - re-authentication required');
      flagged++;
    } catch (error) {
      logger.error(`Failed to flag expired ${accountCollection} account ${userId}/${tokenDoc.id}:`, error);
    }
  }

  return flagged;
}

/** Summary for the Slack alert, or null when the job ran cleanly. */
export function buildRefreshAlert(
  stats: TokenRefreshStats,
  jobErrors: string[],
  newlyExpiredAccounts: number
): string | null {
  const lines: string[] = [...jobErrors];

  const failed = stats.threadsFailed + stats.instagramFailed;
  if (failed > 0) {
    lines.push(`${failed} token refreshes failed (Threads: ${stats.threadsFailed}, Instagram: ${stats.instagramFailed})`);
  }
  if (newlyExpiredAccounts > 0) {
    lines.push(`${newlyExpiredAccounts} accounts have expired tokens and need to reconnect`);
  }

  return lines.length > 0 ? lines.join('\n') : null;
}
