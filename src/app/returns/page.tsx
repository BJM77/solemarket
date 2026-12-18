import type { Metadata } from 'next';
import Link from 'next/link';
import { pageAlternates } from '@/lib/seo/alternates';

export const metadata: Metadata = {
  title: 'Returns & Refunds Policy | Benched',
  description:
    'Read the Benched returns, refunds, and dispute resolution policy for basketball cards and sneakers bought and sold in Australia.',
  alternates: pageAlternates('/returns'),
};

export default function ReturnsPolicyPage() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-8 text-foreground">
      <header className="space-y-2 border-b border-border pb-6">
        <h1 className="text-3xl md:text-4xl font-black tracking-tight">
          Returns &amp; Refunds Policy
        </h1>
        <p className="text-sm text-muted-foreground">
          Last updated: December 2026 · Benched (benched.au) · Perth, Western Australia
        </p>
      </header>

      <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
        <h2 className="text-lg font-bold text-foreground">1. Peer-to-Peer Marketplace</h2>
        <p>
          Benched is an Australian peer-to-peer marketplace connecting independent collectors and
          sellers of basketball cards and sneakers. Buyers pay sellers directly via PayID or cash on
          local pickup. Each listing is sold directly by the named seller.
        </p>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
        <h2 className="text-lg font-bold text-foreground">2. When Returns &amp; Refunds Apply</h2>
        <p>
          Under Australian Consumer Law (ACL) and Benched marketplace standards, buyers are entitled
          to request a return or refund within <strong>14 days of delivery</strong> if an item:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Arrives significantly not as described in the listing photos or description.</li>
          <li>Is damaged in transit due to inadequate packaging.</li>
          <li>Is found to be counterfeit or inauthentic.</li>
          <li>Is the wrong item or size compared to what was ordered.</li>
        </ul>
        <p>
          Change-of-mind returns for trading cards and sneakers are generally not accepted unless
          expressly agreed with the seller prior to purchase.
        </p>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
        <h2 className="text-lg font-bold text-foreground">3. How to Request a Return or Refund</h2>
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>
            Contact the seller directly through Benched Messages within 14 days of receiving your
            order, including clear photos of the issue.
          </li>
          <li>
            If the item is approved for return, send it back in the same condition and protective
            packaging (e.g. penny sleeve, toploader, or original shoebox) using tracked Australia
            Post shipping.
          </li>
          <li>
            Once the seller receives the returned item, refunds are issued back to the buyer via
            PayID or the original payment method within 3–5 business days.
          </li>
        </ol>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-muted-foreground">
        <h2 className="text-lg font-bold text-foreground">4. Return Shipping Costs</h2>
        <p>
          If an item is faulty, counterfeit, damaged, or not as described, the seller is responsible
          for return shipping costs. For any seller-approved change-of-mind return, the buyer covers
          return postage.
        </p>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-muted-foreground border-t border-border pt-6">
        <h2 className="text-lg font-bold text-foreground">5. Need Help or Dispute Assistance?</h2>
        <p>
          If you cannot resolve an issue directly with a seller, contact our Perth support team at{' '}
          <a
            href="mailto:support@benched.au"
            className="text-primary font-bold underline underline-offset-4"
          >
            support@benched.au
          </a>{' '}
          with your listing URL and order details. You can also review our{' '}
          <Link href="/safety-tips" className="text-primary underline underline-offset-4">
            Safety Tips
          </Link>{' '}
          and{' '}
          <Link href="/terms" className="text-primary underline underline-offset-4">
            Terms of Service
          </Link>
          .
        </p>
      </section>
    </main>
  );
}
