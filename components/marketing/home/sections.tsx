import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Reveal } from '../reveal';
import { ProductFrame } from './media';

const W = 'mx-auto w-full max-w-[1320px] px-5 sm:px-8';

/* ---------------------------------------------------------------- Trust */

const PROOFS = [
  {
    title: 'A quote is a promise',
    body: 'Every quotation Nyaya Setu relies on is matched character for character against the source before you see it. If it cannot be verified, it is flagged and never presented as evidence.',
    img: '/marketing/product/crop-playbook.webp', w: 1463, h: 720,
    alt: 'Client playbook position beside the contract clause, marked verbatim and verified against source.',
  },
  {
    title: 'Two readings, not a guess',
    body: 'Where the language supports more than one reading, Nyaya Setu lays out both with the consequences of each, and an independent second review says whether it agrees.',
    img: '/marketing/product/crop-readings.webp', w: 1316, h: 500,
    alt: 'An issue with Reading A and Reading B, marked as a call for the lawyer, with second review confirmed.',
  },
  {
    title: 'A record no one can rewrite',
    body: 'Every read, draft, export and approval is written to a hash-chained audit trail for the matter. Not even Nyaya Setu can edit or delete an entry.',
    img: '/marketing/product/crop-audit.webp', w: 2253, h: 850,
    alt: 'The matter audit trail: chain verified, with each event fingerprinted.',
  },
];

export function Trust() {
  return (
    <section aria-labelledby="trust-title" className="border-t border-foreground/[0.08] bg-paper py-24 sm:py-32">
      <div className={W}>
        <div className="grid gap-6 lg:grid-cols-12">
          <h2 id="trust-title" className="max-w-[16ch] text-balance font-serif text-[36px] leading-[1.05] tracking-[-0.02em] sm:text-[52px] lg:col-span-7">
            Built to be checked, not trusted blindly.
          </h2>
          <p className="max-w-[48ch] text-[17px] leading-[1.6] text-muted-foreground lg:col-span-5 lg:pt-3">
            A lawyer signs the work. So everything Nyaya Setu produces arrives with its source, its reasoning and its history attached.
          </p>
        </div>

        <div className="mt-16 divide-y divide-foreground/[0.09] border-y border-foreground/[0.09]">
          {PROOFS.map((p) => (
            <Reveal key={p.title} className="grid gap-8 py-10 sm:py-14 lg:grid-cols-12 lg:items-center lg:gap-12">
              <div className="lg:col-span-4">
                <h3 className="text-[22px] font-medium tracking-[-0.015em]">{p.title}</h3>
                <p className="mt-3 max-w-[44ch] text-[15.5px] leading-[1.6] text-muted-foreground">{p.body}</p>
              </div>
              <div className="lg:col-span-8">
                <ProductFrame>
                  <Image src={p.img} alt={p.alt} width={p.w} height={p.h} sizes="(min-width: 1024px) 820px, 100vw" className="block h-auto w-full" />
                </ProductFrame>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Overnight */

export function Overnight() {
  return (
    <section aria-labelledby="night-title" className="relative isolate overflow-hidden bg-night text-bone">
      <Image src="/marketing/desk-night.jpg" alt="" fill sizes="100vw" className="-z-20 object-cover object-[50%_60%]" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(8,12,11,0.92)_0%,rgba(8,12,11,0.7)_45%,rgba(8,12,11,0.35)_100%)]" />
      <div className={`${W} grid gap-12 py-24 sm:py-36 lg:grid-cols-12 lg:items-center`}>
        <div className="lg:col-span-5">
          <h2 id="night-title" className="max-w-[14ch] text-balance font-serif text-[36px] leading-[1.05] tracking-[-0.02em] sm:text-[52px]">
            The matter keeps moving after you leave.
          </h2>
          <p className="mt-6 max-w-[46ch] text-[17px] leading-[1.6] text-bone/70">
            New documents and emails are read as they arrive and checked against what the matter already knows. In the morning,
            Today shows what changed, what needs your judgment and what is due.
          </p>
        </div>
        <div className="lg:col-span-7">
          <ProductFrame tone="dark">
            <Image src="/marketing/product/overview.webp" alt="A matter overview: priorities, decisions awaiting judgment, Nyaya Setu's plan, what changed and recent activity." width={2880} height={1800} sizes="(min-width: 1024px) 760px, 100vw" className="block h-auto w-full" />
          </ProductFrame>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Practices */

const PRACTICES = [
  { t: 'Corporate and M&A', d: 'Data room diligence, change-of-control sweeps, consent matrices and disclosure support.' },
  { t: 'Commercial contracts', d: 'First-pass review against your playbook, with deviations and fallback positions.' },
  { t: 'Litigation', d: 'Chronologies, record review and issue lists drawn from the case file.' },
  { t: 'Employment', d: 'Agreements, restrictive covenants and change-in-control payments.' },
  { t: 'Personal injury', d: 'Intake from the first call, deadlines, and claim files that stay current.' },
  { t: 'Immigration', d: 'Petition intake, evidence gathering and document checklists.' },
];

export function Practices() {
  return (
    <section id="practices" aria-labelledby="practices-title" className="scroll-mt-16 bg-background py-24 sm:py-36">
      <div className={`${W} grid gap-14 lg:grid-cols-12`}>
        <div className="lg:col-span-5">
          <h2 id="practices-title" className="max-w-[14ch] text-balance font-serif text-[36px] leading-[1.05] tracking-[-0.02em] sm:text-[52px]">
            For the work your firm already does.
          </h2>
          <p className="mt-6 max-w-[42ch] text-[17px] leading-[1.6] text-muted-foreground">
            Nyaya Setu uses your precedents, playbooks and matter history, so the work reads like your firm wrote it. The matter types
            are the ones on your docket.
          </p>
          <div className="relative mt-10 hidden aspect-[4/3] overflow-hidden rounded-[14px] lg:block">
            <Image src="/marketing/library.jpg" alt="A reading room lined with law books." fill sizes="460px" className="object-cover" />
          </div>
        </div>
        <dl className="lg:col-span-6 lg:col-start-7">
          {PRACTICES.map((p) => (
            <div key={p.t} className="grid gap-2 border-t border-foreground/10 py-6 last:border-b sm:grid-cols-[minmax(0,13rem)_1fr] sm:gap-8">
              <dt className="text-[18px] font-medium tracking-[-0.01em]">{p.t}</dt>
              <dd className="text-[15.5px] leading-[1.6] text-muted-foreground">{p.d}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Security */

const CONTROLS = [
  { t: 'Matter walls', d: 'Access follows the matter team and ethical walls. Nyaya Setu sees only what the matter allows.' },
  { t: 'Your models, your region', d: 'Firm-approved model providers only, with zero data retention routing. Data stays in the United States or India.' },
  { t: 'The client’s AI terms', d: 'Each client’s position on AI is recorded on the matter and enforced on every request.' },
  { t: 'Approval before anything leaves', d: 'External emails, filings and irreversible actions wait for a named lawyer.' },
];

export function Security() {
  return (
    <section id="security" aria-labelledby="security-title" className="relative isolate scroll-mt-16 overflow-hidden bg-night text-bone">
      <Image src="/marketing/colonnade.jpg" alt="" fill sizes="100vw" className="-z-20 object-cover opacity-40" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(8,12,11,0.75),rgba(8,12,11,0.92))]" />
      <div className={`${W} py-24 sm:py-36`}>
        <div className="grid gap-8 lg:grid-cols-12">
          <h2 id="security-title" className="max-w-[15ch] text-balance font-serif text-[36px] leading-[1.05] tracking-[-0.02em] sm:text-[52px] lg:col-span-7">
            Built for privileged work from the first line.
          </h2>
          <p className="max-w-[46ch] text-[17px] leading-[1.6] text-bone/70 lg:col-span-5 lg:pt-3">
            Confidentiality is not a setting you remember to switch on. Walls, policies and approvals are part of how every piece
            of work is done.
          </p>
        </div>
        <dl className="mt-16 grid gap-px overflow-hidden rounded-[14px] bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {CONTROLS.map((c) => (
            <div key={c.t} className="bg-night/85 p-6 backdrop-blur-sm sm:p-8">
              <dt className="text-[17px] font-medium">{c.t}</dt>
              <dd className="mt-3 text-[14.5px] leading-[1.6] text-bone/65">{c.d}</dd>
            </div>
          ))}
        </dl>
        <Link href="/security" className="group mt-10 inline-flex items-center gap-2 rounded-sm text-[15px] font-medium text-bone underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60">
          Security and data controls
          <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Close */

export function FinalCta() {
  return (
    <section id="final-cta" aria-labelledby="final-title" className="bg-background py-24 sm:py-36">
      <div className={W}>
        <div className="grid gap-10 border-t border-foreground/10 pt-12 lg:grid-cols-12 lg:items-end">
          <h2 id="final-title" className="max-w-[13ch] text-balance font-serif text-[44px] leading-[1] tracking-[-0.025em] sm:text-[72px] lg:col-span-8">
            See Nyaya Setu run one of your matters.
          </h2>
          <div className="lg:col-span-4">
            <p className="max-w-[40ch] text-[16px] leading-[1.6] text-muted-foreground">
              Thirty minutes, built around your practice. Bring a matter type and we will show you the work, start to finish.
            </p>
            <div className="mt-7">
              <Link
                href="/demo"
                className="group inline-flex h-12 items-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-medium text-background transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Book a demo
                <ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
