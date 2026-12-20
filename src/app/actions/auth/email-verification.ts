'use server';

import crypto from 'crypto';
import { firestoreDb } from '@/lib/firebase/admin';
import { sendEmail } from '@/services/email';
import { checkRateLimit } from '@/lib/rate-limit-guard';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_VERIFY_ATTEMPTS = 5;

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function hashCode(email: string, code: string): string {
  return crypto.createHash('sha256').update(`${email}:${code}`).digest('hex');
}

function hashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generates a cryptographically random 6-digit verification code and sends it to the user's email.
 * Rate-limited per email and globally, stores only a SHA-256 hash, and expires in 10 minutes.
 */
export async function sendActionVerificationEmail(rawEmail: string) {
  const email = normalizeEmail(rawEmail);
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return { success: false, error: 'Please enter a valid email address.' };
  }

  const emailAllowed = await checkRateLimit('otp-send', {
    limit: 3,
    windowSeconds: 900,
    identifier: email,
    persistent: true,
  });
  if (!emailAllowed) {
    return { success: false, error: 'Too many verification codes requested. Please wait 15 minutes.' };
  }

  // Cryptographically secure 6-digit code
  const code = crypto.randomInt(100000, 1000000).toString();
  const codeHash = hashCode(email, code);
  const expires = new Date(Date.now() + 10 * 60 * 1000);

  try {
    await firestoreDb.collection('action_verifications').doc(email).set({
      codeHash,
      expires,
      used: false,
      attempts: 0,
      createdAt: new Date(),
    });

    const result = await sendEmail({
      from: 'Benched Verification <onboarding@benched.au>',
      to: email,
      subject: `Action Required: ${code} is your code`,
      html: `
                <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 30px; border: 1px solid #e2e8f0; border-radius: 16px; color: #1a202c; background-color: #ffffff;">
                  <div style="text-align: center; margin-bottom: 30px;">
                    <h1 style="color: #f26c0d; margin: 0; font-size: 28px; font-weight: 900; letter-spacing: -0.5px;">BENCHED</h1>
                    <p style="color: #718096; font-size: 14px; margin-top: 5px;">MARKETPLACE VERIFICATION</p>
                  </div>
                  
                  <h2 style="color: #1a202c; font-size: 20px; font-weight: 700; text-align: center; margin-bottom: 20px;">Confirm Your Offer</h2>
                  
                  <p style="font-size: 16px; line-height: 1.6; text-align: center; color: #4a5568;">
                    You're about to place an offer or message a seller. Please use the verification code below to confirm this action:
                  </p>
                  
                  <div style="background: #f7fafc; padding: 40px; text-align: center; border-radius: 12px; margin: 30px 0; border: 2px dashed #cbd5e0;">
                    <span style="font-size: 48px; font-weight: 900; letter-spacing: 12px; color: #1a202c; font-family: monospace;">${code}</span>
                  </div>
                  
                  <div style="background: #fffaf0; padding: 15px; border-left: 4px solid #f26c0d; border-radius: 4px; margin-bottom: 30px;">
                    <p style="font-size: 13px; color: #744210; margin: 0;"><strong>Security Note:</strong> This code is valid for 10 minutes. <strong>Never</strong> share this code with anyone, including Benched staff.</p>
                  </div>
                  
                  <p style="font-size: 14px; color: #718096; text-align: center;">If you did not attempt this action, please delete this email immediately and secure your account.</p>
                  
                  <hr style="border: 0; border-top: 1px solid #edf2f7; margin: 30px 0;" />
                  
                  <p style="font-size: 12px; color: #a0aec0; text-align: center;">&copy; ${new Date().getFullYear()} Benched Australia. All rights reserved.</p>
                </div>
            `,
    });

    if (!result.success) {
      return { success: false, error: result.error || 'Failed to send verification email.' };
    }

    return { success: true };
  } catch (err: any) {
    console.error('Error in sendActionVerificationEmail:', err);
    return { success: false, error: 'Internal server error.' };
  }
}

/**
 * Verifies a 6-digit code against the stored SHA-256 hash using timing-safe comparison.
 * Locks out after 5 failed attempts and rate-limits verification calls per email.
 */
export async function verifyActionCode(rawEmail: string, userCode: string) {
  const email = normalizeEmail(rawEmail);
  const code = String(userCode || '').trim();
  if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) {
    return { success: false, error: 'Invalid email or verification code.' };
  }

  const allowed = await checkRateLimit('otp-verify', {
    limit: 10,
    windowSeconds: 900,
    identifier: email,
    persistent: true,
  });
  if (!allowed) {
    return { success: false, error: 'Too many verification attempts. Please request a new code later.' };
  }

  try {
    const docRef = firestoreDb.collection('action_verifications').doc(email);
    const docSnap = await docRef.get();

    if (!docSnap.exists) {
      return { success: false, error: 'No verification code found. Please request a new one.' };
    }

    const data = docSnap.data();
    if (!data) return { success: false, error: 'Invalid verification data.' };

    if (data.used) {
      return { success: false, error: 'This code has already been used. Please request a new one.' };
    }

    const attempts = Number(data.attempts || 0);
    if (attempts >= MAX_VERIFY_ATTEMPTS) {
      await docRef.update({ used: true });
      return { success: false, error: 'Too many incorrect attempts. Please request a new code.' };
    }

    if (new Date() > data.expires.toDate()) {
      return { success: false, error: 'Verification code expired. Please request a new one.' };
    }

    const storedHash = typeof data.codeHash === 'string'
      ? data.codeHash
      : typeof data.code === 'string'
        ? hashCode(email, data.code)
        : '';

    const candidateHash = hashCode(email, code);
    if (!storedHash || !hashesEqual(storedHash, candidateHash)) {
      await docRef.update({ attempts: attempts + 1 });
      return { success: false, error: 'Incorrect code. Please try again.' };
    }

    await docRef.update({ used: true });
    return { success: true };
  } catch (err: any) {
    console.error('Error in verifyActionCode:', err);
    return { success: false, error: 'Verification failed.' };
  }
}
