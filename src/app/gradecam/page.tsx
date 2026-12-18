import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Layers, ScanLine, Search } from 'lucide-react';
import { QUALITY_DISCLAIMER } from '@/lib/gradecam/quality-score';

export const metadata: Metadata = {
  title: 'GradeCam — Multi-Card Capture & Photo Quality Check',
  robots: { index: false, follow: false },
};

export default function GradeCamLandingPage() {
  return (
    <div className="min-h-dvh bg-zinc-950 text-white px-4 py-10">
      <div className="max-w-xl mx-auto space-y-6">
        <div className="space-y-1.5">
          <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            GradeCam v2
          </span>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            Angled Multi-Card Capture &amp; Photo Quality Check
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Lay out cards at any angle, snap all fronts in one shot, flip them in place, and let spatial correspondence pair every back automatically.
          </p>
        </div>

        <div className="space-y-3">
          <Link
            href="/gradecam/multi"
            className="group block p-5 rounded-2xl border border-emerald-500/35 bg-zinc-900/90 hover:bg-zinc-900 hover:border-emerald-400 transition-all"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-emerald-500 text-slate-950 shrink-0">
                  <Layers className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-bold text-base flex items-center gap-2">
                    Multiple Cards (Angled + Smart Flip)
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold">
                      New
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                    Detect N cards at any angle in one frame, perspective-straighten each to 5:7, flip in place, auto-pair with Hungarian matching, and score per-card BQI.
                  </p>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 text-zinc-500 group-hover:text-emerald-400 group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
            </div>
          </Link>

          <Link
            href="/sell/autofast"
            className="group block p-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 hover:border-zinc-700 transition-all"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-amber-500 text-slate-950 shrink-0">
                  <ScanLine className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-bold text-base">Single Card (Autofast / AutoCard)</div>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                    Rapid 1-by-1 auto-shutter burst selection with steady corner lock and background AI drafting.
                  </p>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 text-zinc-500 group-hover:text-white transition-all shrink-0 mt-1" />
            </div>
          </Link>

          <Link
            href="/loupe"
            className="group block p-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 hover:border-zinc-700 transition-all"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-teal-500 text-slate-950 shrink-0">
                  <Search className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-bold text-base">Card Loupe &amp; Centering</div>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                    Auditable pixel centering lines and 4-corner zoomed inspection checklist for shows and trades.
                  </p>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 text-zinc-500 group-hover:text-white transition-all shrink-0 mt-1" />
            </div>
          </Link>
        </div>

        <p className="text-[11px] text-zinc-500 text-center pt-2">{QUALITY_DISCLAIMER}</p>
      </div>
    </div>
  );
}
