import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

// Saved searches moved to My Wants (/wants), alongside watched listings.
export default function SavedSearchesRedirect() {
  redirect('/wants');
}
