import { notFound } from "next/navigation";
import { pageAlternates } from '@/lib/seo/alternates';
import { pageOpenGraph } from '@/lib/seo/og';
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ArrowRight, Zap, ShieldCheck, Repeat, DollarSign, Info } from "lucide-react";
import { brandConfig } from "@/config/brand";
import competitors from "@/content/conquesting/competitors.json";
import { fitMetaDescription } from '@/lib/seo/page-descriptions';
import BreadcrumbSchema from "@/components/seo/BreadcrumbSchema";
import { SeoFaqSection } from "@/components/seo/SeoFaqSection";

interface Props {
  params: Promise<{ competitor: string }>;
}

export async function generateStaticParams() {
  return Object.keys(competitors).map((competitor) => ({ competitor }));
}

export async function generateMetadata({ params }: Props) {
  const { competitor: slug } = await params;
  const competitor = (competitors as Record<string, any>)[slug];

  if (!competitor) return { title: "Page Not Found" };

  const title = `Bought Shoes from ${competitor.name}? Recycle Your Old Pairs Free | Benched Australia`;
  const description = fitMetaDescription(
    `Independent Australian sneaker marketplace. Bought a new pair from ${competitor.name}? Recycle your old shoes on Benched with 0% seller fees — you might be surprised what they could be worth.`
  );

  return {
    title,
    description,
    alternates: pageAlternates(`/shop-at/${slug}`),
    openGraph: pageOpenGraph({ title, description, path: `/shop-at/${slug}` }),
  };
}

export default async function ConquestingPage({ params }: Props) {
  const { competitor: slug } = await params;
  const competitor = (competitors as Record<string, any>)[slug];

  if (!competitor) {
    notFound();
  }

  const otherRetailers = Object.entries(competitors as Record<string, any>)
    .filter(([key]) => key !== slug);

  const faqs = [
    {
      question: `Is Benched affiliated with ${competitor.name}?`,
      answer: `No. Benched is a 100% independent Australian peer-to-peer marketplace and has nothing to do with ${competitor.name}. We are not affiliated with, endorsed by, or partnered with ${competitor.name} in any way.`,
    },
    {
      question: `Why recycle my old shoes on Benched after buying from ${competitor.name}?`,
      answer: `Once you buy a fresh pair from ${competitor.name}, your older sneakers or basketball shoes often still have plenty of life and collector value. Listing on Benched is 100% free with 0% seller fees — you might be surprised what they could be worth to another Aussie collector.`,
    },
    {
      question: "How do I get paid when my shoes sell?",
      answer: "Buyers pay you directly via Australian PayID or cash on pickup in Perth, WA. Benched takes 0% commission so you keep every dollar.",
    },
  ];

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <BreadcrumbSchema
        items={[
          { name: "Home", item: "/" },
          { name: "Shoes", item: "/shoes" },
          { name: `Recycle After ${competitor.name}`, item: `/shop-at/${slug}` },
        ]}
      />

      {/* Hero Section */}
      <section className="relative pt-14 pb-14 lg:pt-24 lg:pb-20 overflow-hidden border-b border-border/50">
        <div className="absolute inset-0 bg-gradient-to-b from-primary/5 via-transparent to-transparent pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 relative">
          <div className="grid lg:grid-cols-2 gap-10 items-center">
            <div className="flex flex-col space-y-6 text-center lg:text-left">
              <div className="inline-flex items-center gap-2 self-center lg:self-start px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-bold uppercase tracking-wider">
                <Zap className="h-3.5 w-3.5 fill-primary" />
                Recycle Your Old Shoes · 0% Seller Fees
              </div>

              <h1 className="text-4xl md:text-6xl font-black tracking-tight leading-[1.08]">
                Bought new kicks from {competitor.name}?{" "}
                <span className="text-primary tracking-tighter">Recycle your old pair free.</span>
              </h1>

              <p className="text-lg md:text-xl text-muted-foreground max-w-xl mx-auto lg:mx-0 leading-relaxed">
                {competitor.message}
              </p>

              {/* Clear Independent Disclaimer */}
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-left text-xs sm:text-sm text-foreground">
                <Info className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Independent Notice:</strong> Benched has nothing to do with{" "}
                  <strong>{competitor.name}</strong> and is not affiliated with or endorsed by them. We just think Benched is a great way to recycle your old shoes once you buy a pair from{" "}
                  <strong>{competitor.name}</strong> — you might be surprised what they could be worth!
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3 justify-center lg:justify-start pt-1">
                <Button asChild size="lg" className="h-14 px-8 rounded-full text-base font-bold shadow-xl shadow-primary/20 group">
                  <Link href="/sell/create">
                    List Your Old Shoes Free
                    <ArrowRight className="ml-2 h-5 w-5 transition-transform group-hover:translate-x-1" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="lg" className="h-14 px-8 rounded-full text-base font-bold">
                  <Link href="/shoes">
                    Shop Sneakers on Benched
                  </Link>
                </Button>
              </div>

              <div className="flex items-center justify-center lg:justify-start gap-8 pt-2">
                <div className="flex flex-col items-center lg:items-start gap-1">
                  <span className="text-2xl font-black">0%</span>
                  <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-widest">Seller Fees</span>
                </div>
                <div className="h-10 w-px bg-border" />
                <div className="flex flex-col items-center lg:items-start gap-1">
                  <span className="text-2xl font-black">PayID</span>
                  <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-widest">Or Perth Cash</span>
                </div>
                <div className="h-10 w-px bg-border" />
                <div className="flex flex-col items-center lg:items-start gap-1">
                  <span className="text-2xl font-black">AU</span>
                  <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-widest">Local Collectors</span>
                </div>
              </div>
            </div>

            <div className="relative group">
              <div className="absolute -inset-4 bg-gradient-to-tr from-primary/20 to-accent/20 rounded-[2rem] blur-2xl opacity-50 group-hover:opacity-75 transition duration-500" />
              <div className="relative bg-white dark:bg-gray-900 border border-border/50 rounded-3xl overflow-hidden shadow-2xl">
                <div className="aspect-[4/3] relative">
                  <Image
                    src={competitor.heroImage}
                    alt={`Recycle your old shoes after shopping at ${competitor.name}`}
                    fill
                    className="object-contain p-12 transition-transform duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/15 to-transparent pointer-events-none" />
                </div>
              </div>

              <div className="absolute -top-5 -right-5 bg-primary text-primary-foreground p-5 rounded-2xl shadow-xl transform rotate-3 border-4 border-background">
                <span className="block text-3xl font-black">$0</span>
                <span className="block text-[10px] uppercase font-bold tracking-tighter">Selling Fees</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Value Prop Grid */}
      <section className="py-16 bg-muted/30">
        <div className="max-w-7xl mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-black tracking-tight mb-3">
              Why Recycle Your Old Shoes on {brandConfig.company.name}?
            </h2>
            <p className="text-muted-foreground text-base md:text-lg max-w-2xl mx-auto">
              List in under 60 seconds and get paid directly by Australian buyers via PayID or cash on pickup.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div className="bg-background border border-border/50 p-8 rounded-3xl shadow-sm">
              <div className="w-12 h-12 bg-primary/10 rounded-2xl flex items-center justify-center mb-5">
                <DollarSign className="h-6 w-6 text-primary" />
              </div>
              <h3 className="text-xl font-bold mb-3">Keep 100% of Your Sale</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Zero listing fees and 0% seller commission. Unlike 13%+ marketplace fees, every dollar stays in your pocket to help pay for your new pair from {competitor.name}.
              </p>
            </div>

            <div className="bg-background border border-border/50 p-8 rounded-3xl shadow-sm">
              <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center mb-5">
                <ShieldCheck className="h-6 w-6 text-emerald-600" />
              </div>
              <h3 className="text-xl font-bold mb-3">Built for Aussie Collectors</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                US shoe size filters, in-chat Deal Tracker with Australia Post / Team Global Express / Sendle links, and PayID scam warnings built right in.
              </p>
            </div>

            <div className="bg-background border border-border/50 p-8 rounded-3xl shadow-sm">
              <div className="w-12 h-12 bg-orange-500/10 rounded-2xl flex items-center justify-center mb-5">
                <Repeat className="h-6 w-6 text-orange-600" />
              </div>
              <h3 className="text-xl font-bold mb-3">Give Your Kicks a Second Life</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Pre-loved Jordans, Kobes, LeBrons, and lifestyle sneakers hold real value in Australia. Recycle them instead of letting them sit in the closet.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Section + FAQPage JSON-LD */}
      <SeoFaqSection heading={`Recycling Shoes After Shopping at ${competitor.name} — FAQ`} questions={faqs} />

      {/* Final CTA */}
      <section className="py-16 bg-primary text-primary-foreground">
        <div className="max-w-4xl mx-auto px-4 text-center">
          <h2 className="text-3xl md:text-5xl font-black tracking-tight mb-5">
            Find out what your old shoes are worth
          </h2>
          <p className="text-base md:text-xl opacity-90 mb-8 max-w-2xl mx-auto">
            List your pre-loved sneakers on Benched in under 60 seconds with 0% seller fees.
          </p>
          <Button asChild size="lg" variant="secondary" className="h-14 px-10 rounded-full text-base font-bold shadow-xl">
            <Link href="/sell/create">
              Start Selling Free
            </Link>
          </Button>
        </div>
      </section>

      {/* Internal Links to Other Retailer Pages + Trademark Disclaimer */}
      <section className="py-10 border-t border-border/50 bg-muted/20">
        <div className="max-w-5xl mx-auto px-4 space-y-6 text-center">
          <div className="flex flex-wrap justify-center gap-2">
            {otherRetailers.map(([key, item]) => (
              <Link
                key={key}
                href={`/shop-at/${key}`}
                className="rounded-full border border-border bg-background px-3 py-1 text-xs font-bold text-muted-foreground hover:border-primary hover:text-primary transition-colors"
              >
                Recycle after {item.name}
              </Link>
            ))}
          </div>
          <p className="text-xs text-muted-foreground max-w-3xl mx-auto">
            Disclaimer: Benched (benched.au) is an independent Australian peer-to-peer marketplace and has no affiliation, sponsorship, or partnership with {competitor.name} or any brand mentioned on this page. All trademarks belong to their respective owners.
          </p>
        </div>
      </section>
    </div>
  );
}
