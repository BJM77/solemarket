import type { Metadata } from 'next';

// Private to the signed-in owner: never indexed, never cached by a CDN (see edge-routing PRIVATE_PAGES).
export const metadata: Metadata = {
  title: 'My Collection',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};
export const dynamic = 'force-dynamic';

export default function CollectionLayout({ children }: { children: React.ReactNode }) {
  return <div className="container max-w-6xl py-8 md:py-12">{children}</div>;
}
