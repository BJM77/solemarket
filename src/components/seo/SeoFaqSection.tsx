import FAQSchema from './FAQSchema';
import { ChevronDown } from 'lucide-react';

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export function SeoFaqSection({
  heading = 'Frequently Asked Questions',
  questions,
}: {
  heading?: string;
  questions: SeoFaqItem[];
}) {
  if (!questions.length) return null;

  return (
    <section className="container mx-auto px-4 py-10 border-t border-border/50 max-w-4xl">
      <FAQSchema questions={questions} />
      <h2 className="text-xl md:text-2xl font-black uppercase tracking-tight mb-4">
        {heading}
      </h2>
      <div className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-card/50">
        {questions.map((item) => (
          <details key={item.question} className="group px-4 py-3.5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm md:text-base font-bold text-foreground">
              <span>{item.question}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-2.5 text-sm text-muted-foreground leading-relaxed">
              {item.answer}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
