import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

// My Collection moved to /collection (a private per-user collection, not listing drafts).
export default function ProfileCollectionRedirect() {
  redirect('/collection');
}
