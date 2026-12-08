import { permanentRedirect } from 'next/navigation';

/**
 * This page used to show dispute statistics and an automated refund process that Benched
 * doesn't have (buyers pay sellers directly by PayID or cash, so Benched can't refund).
 * Send visitors to How it works, which describes what actually happens.
 */
export default function DisputesPage() {
  permanentRedirect('/how-it-works');
}
