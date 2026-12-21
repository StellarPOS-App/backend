import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { config } from '@/config/config';

/**
 * AES-256-GCM encryption for small secrets stored in the database (2FA
 * seeds), so a copied database file alone does not reveal them. HKDF derives
 * an encryption-specific key from ENCRYPTION_KEY; JWT_SECRET is not involved.
 */
const key = Buffer.from(
  hkdfSync(
    'sha256',
    Buffer.from(config.encryption.key, 'hex'),
    'stellarpos:secretbox:hkdf-salt:v1',
    'stellarpos:totp-secret-encryption:v1',
    32,
  ),
);

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
}

export function open(sealed: string): string {
  const [iv, tag, body] = sealed.split('.').map((p) => Buffer.from(p, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}
