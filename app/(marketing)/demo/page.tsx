import type { Metadata } from 'next';
import Image from 'next/image';
import { Container } from '@/components/marketing/primitives';
import { DemoForm } from '@/components/marketing/demo-form';

export const metadata: Metadata = {
  title: { absolute: 'Book a demo | CouncilGPT' },
  description:
    'Book a 30-minute CouncilGPT demo built around your practice: intake from a client call, document review, issues measured against your playbook, and work product ready to send.',
  alternates: { canonical: '/demo' },
};

const AGENDA = [
  'A client call becomes a new matter, with every field sourced',
  'A data room reviewed, with each answer linked to its clause',
  'Issues set against a playbook, and the calls left to you',
  'Work product exported to Word, with citations as footnotes',
];

export default async function DemoPage({ searchParams }: { searchParams: Promise<{ topic?: string | string[] }> }) {
  const { topic } = await searchParams;
  const t = Array.isArray(topic) ? topic[0] : topic;

  return (
    <section aria-labelledby="demo-page-title" className="py-14 sm:py-20">
      <Container className="max-w-[1320px]">
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h1 id="demo-page-title" className="text-balance font-serif text-[44px] leading-[1.02] tracking-[-0.02em] sm:text-[60px]">
              See Nyaya Setu run one of your matters.
            </h1>
            <p className="mt-6 max-w-[44ch] text-[17px] leading-relaxed text-muted-foreground">
              Thirty minutes with our team, built around your practice. Pick a time that suits you; it is held the moment you book.
            </p>

            <ul className="mt-10 border-t border-foreground/10">
              {AGENDA.map((s) => (
                <li key={s} className="border-b border-foreground/10 py-4 text-[15.5px] leading-snug">{s}</li>
              ))}
            </ul>

            <div className="relative mt-10 hidden overflow-hidden rounded-[14px] ring-1 ring-black/[0.07] lg:block">
              <Image
                src="/marketing/product/crop-intake.webp"
                alt="The intake panel after a client call: transcript summary and the fields Nyaya Setu filled in the form."
                width={798}
                height={1318}
                sizes="420px"
                className="block h-auto w-full"
              />
            </div>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <DemoForm defaultTopic={t} />
          </div>
        </div>
      </Container>
    </section>
  );
}
