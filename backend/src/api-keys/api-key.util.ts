import { createHash, randomBytes } from 'node:crypto';

/**
 * API key format:  ifk_<tenant id, 32 hex chars>_<43 chars base64url (256 random bits)>
 *
 * The tenant id is embedded so the gateway can open the correct tenant context (and so
 * RLS applies) BEFORE the key is looked up. It is an identifier, not a secret: authenticity
 * is proven by the 256-bit random part, of which only a SHA-256 hash is stored.
 */
const KEY_RE = /^ifk_([0-9a-f]{32})_([A-Za-z0-9_-]{43})$/;

export function generateApiKey(tenantId: string): { key: string; prefix: string; hash: string } {
  const secret = randomBytes(32).toString('base64url');
  const key = `ifk_${tenantId.replace(/-/g, '')}_${secret}`;
  return { key, prefix: `ifk_${secret.slice(0, 8)}`, hash: hashApiKey(key) };
}

export function parseApiKey(raw: string): { tenantId: string } | null {
  const m = KEY_RE.exec(raw);
  if (!m) return null;
  const h = m[1];
  return { tenantId: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` };
}

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
