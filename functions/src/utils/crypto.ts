import * as crypto from 'crypto';
import logger from './logger';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96 bits for GCM

export interface EncryptedData {
  v: number;
  iv: string;
  tag: string;
  data: string;
}

// Cache the encryption key to avoid repeated warnings
let cachedKey: Buffer | null = null;
let keyWarningShown = false;

export function getEncryptionKey(): Buffer {
  // Return cached key if available
  if (cachedKey) {
    return cachedKey;
  }

  // Check for environment variable first
  const sessionKey = process.env.SESSION_KEY;
  if (sessionKey) {
    cachedKey = Buffer.from(sessionKey, 'base64');
    return cachedKey;
  }

  // SECURITY: Only allow fallback in development/test environments
  const nodeEnv = process.env.NODE_ENV;
  const isDevOrTest = nodeEnv === 'development' || nodeEnv === 'test' || process.env.FUNCTIONS_EMULATOR === 'true';

  if (!isDevOrTest) {
    throw new Error(
      'CRITICAL: SESSION_KEY environment variable is not set. ' +
      'This is required for token encryption in production. ' +
      'Set it via: firebase functions:secrets:set SESSION_KEY'
    );
  }

  // Development/test fallback - use a session-unique key
  // This key changes every time the server restarts, making it clear tokens won't persist
  if (!keyWarningShown) {
    logger.warn('SESSION_KEY not found - using ephemeral development key. Tokens will not persist across server restarts.');
    keyWarningShown = true;
  }

  // Generate a random key for this session (not persistent across restarts)
  cachedKey = crypto.randomBytes(32);
  return cachedKey;
}

export function encrypt(plaintext: string | object): EncryptedData {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const text = typeof plaintext === 'string' ? plaintext : JSON.stringify(plaintext);

  let encrypted = cipher.update(text, 'utf8', 'base64');
  encrypted += cipher.final('base64');

  // Get the authentication tag from GCM mode
  const authTag = cipher.getAuthTag();

  return {
    v: 2, // New version with better key handling
    iv: iv.toString('base64'),
    tag: authTag.toString('base64'),
    data: encrypted,
  };
}

export function decrypt(encryptedData: EncryptedData): string {
  const key = getEncryptionKey();

  if (encryptedData.v === 1) {
    // Legacy fallback for old encryption format
    return decryptLegacy(encryptedData, key);
  }

  if (encryptedData.v !== 2) {
    throw new Error(`Unsupported encryption version: ${encryptedData.v}`);
  }

  // Decode IV and auth tag
  const iv = Buffer.from(encryptedData.iv, 'base64');
  const authTag = Buffer.from(encryptedData.tag, 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedData.data, 'base64', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

// Legacy decryption for backwards compatibility
function decryptLegacy(encryptedData: EncryptedData, key: Buffer): string {
  logger.warn('Using legacy decryption - consider re-encrypting data');

  // Legacy version used hash-based tag verification instead of GCM auth tag
  const expectedTag = crypto.createHash('sha256')
    .update(encryptedData.data + encryptedData.iv)
    .digest('base64')
    .slice(0, 22);

  if (expectedTag !== encryptedData.tag) {
    throw new Error('Authentication tag verification failed');
  }

  // For legacy v1, try to decrypt using a fallback approach
  // Since we can't use createDecipher anymore, we'll use createDecipheriv with the IV
  const iv = Buffer.from(encryptedData.iv, 'base64');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);

  let decrypted = decipher.update(encryptedData.data, 'base64', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

export function decryptJson<T>(encryptedData: EncryptedData): T {
  const decrypted = decrypt(encryptedData);
  return JSON.parse(decrypted);
}

/** Reads a stored credential. Plain strings were saved before credentials were encrypted. */
export function readCredential(stored: string | EncryptedData | null | undefined): string {
  if (!stored) return '';
  if (typeof stored === 'string') return stored;
  try {
    return decrypt(stored);
  } catch (error) {
    logger.error('Failed to decrypt stored credential:', error);
    return '';
  }
}
