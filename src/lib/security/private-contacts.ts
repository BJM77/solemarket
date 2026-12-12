/**
 * Private contact vault fields (private_contacts/{uid}, Admin SDK only).
 * Pure validation lives here so it can be unit tested; Firestore access is in private-contacts-server.ts.
 */
export const PRIVATE_CONTACT_KEYS = ['phoneNumber', 'contactEmail', 'payId', 'streetAddress', 'suburb', 'postcode', 'abn'] as const;
export type PrivateContactKey = typeof PRIVATE_CONTACT_KEYS[number];
export type PrivateContact = Partial<Record<PrivateContactKey, string>>;

const MAX: Record<PrivateContactKey, number> = { phoneNumber: 20, contactEmail: 254, payId: 254, streetAddress: 200, suburb: 80, postcode: 4, abn: 11 };

export type ValidationResult = { ok: true; value: PrivateContact } | { ok: false; error: string };

export function validatePrivateContact(input: unknown): ValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Body must be an object.' };
  const src = input as Record<string, unknown>;
  const unknownKeys = Object.keys(src).filter((k) => !(PRIVATE_CONTACT_KEYS as readonly string[]).includes(k));
  if (unknownKeys.length) return { ok: false, error: 'Unknown fields: ' + unknownKeys.slice(0, 5).join(', ') };
  const out: PrivateContact = {};
  for (const k of PRIVATE_CONTACT_KEYS) {
    if (!(k in src)) continue;
    const v = src[k];
    if (v === null || v === '') { out[k] = ''; continue; }
    if (typeof v !== 'string') return { ok: false, error: k + ' must be text.' };
    const s = k === 'abn' ? v.replace(/\s/g, '') : v.trim();
    if (s.length > MAX[k]) return { ok: false, error: k + ' is too long.' };
    if (k === 'phoneNumber' && !/^\+?[0-9 ()-]{6,20}$/.test(s)) return { ok: false, error: 'Phone number is not valid.' };
    if ((k === 'contactEmail') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return { ok: false, error: 'Email is not valid.' };
    if (k === 'postcode' && !/^[0-9]{4}$/.test(s)) return { ok: false, error: 'Postcode must be 4 digits.' };
    if (k === 'abn' && !/^[0-9]{11}$/.test(s.replace(/\s/g, ''))) return { ok: false, error: 'ABN must be 11 digits.' };
    out[k] = k === 'abn' ? s.replace(/\s/g, '') : s;
  }
  if (!Object.keys(out).length) return { ok: false, error: 'Nothing to update.' };
  return { ok: true, value: out };
}

/** Build the contact record, preferring the vault and falling back to the legacy users/{uid} fields. */
export function mergeContact(vault: Record<string, unknown> | null | undefined, legacyUser: Record<string, unknown> | null | undefined): PrivateContact & { source: 'vault' | 'legacy' | 'none' } {
  const pick = (o: Record<string, unknown> | null | undefined, k: string) => (o && typeof o[k] === 'string' ? (o[k] as string) : '');
  if (vault) {
    const out: PrivateContact = {};
    for (const k of PRIVATE_CONTACT_KEYS) out[k] = pick(vault, k);
    // Fill gaps from legacy until the user saves through the vault.
    if (!out.phoneNumber) out.phoneNumber = pick(legacyUser, 'phoneNumber');
    return { ...out, source: 'vault' };
  }
  if (legacyUser) {
    return {
      phoneNumber: pick(legacyUser, 'phoneNumber'), contactEmail: pick(legacyUser, 'email'), payId: '',
      streetAddress: '', suburb: pick(legacyUser, 'location'), postcode: '', abn: pick(legacyUser, 'abn'), source: 'legacy',
    };
  }
  return { source: 'none' };
}
