import type { Metadata } from 'next';
import Link from 'next/link';
import { Boxes, History, KeyRound, SlidersHorizontal, UserCheck } from 'lucide-react';
import { Container, Eyebrow, PrimaryCta } from '@/components/marketing/primitives';
import { cn } from '@/lib/utils';

export const metadata: Metadata = {
  title: { absolute: 'Security & Data Controls | CouncilGPT' },
  description:
    'How CouncilGPT is designed for confidential legal work: matter isolation, role and policy controls, model governance, human checkpoints and an auditable, tamper-evident activity record.',
  alternates: { canonical: '/security' },
};

const CONTROLS = [
  {
    icon: Boxes,
    t: 'Matter isolation',
    d: 'Keep matter context and work product separated according to authorized access.',
    how: [
      'The matter is the boundary for documents, work product, plans, approvals and activity.',
      'Access is checked on the server for every request — membership of the matter team is required.',
      'Ethical walls screen named people from a matter, and denied access attempts are recorded.',
    ],
  },
  {
    icon: KeyRound,
    t: 'Role & policy controls',
    d: 'Define who may see a matter and what Nyaya Setu may do with its information.',
    how: [
      'Roles such as partner, associate, paralegal and knowledge carry different permissions.',
      'Firm policy classifies actions by consequence: read and analyze, draft internally, finalize, and external or irreversible.',
      'Policy is enforced by the application, not by instructions in a prompt.',
    ],
  },
  {
    icon: SlidersHorizontal,
    t: 'Model governance',
    d: 'Route requests only through approved model providers and data-handling configurations.',
    how: [
      'Lawyers do not pick models. CouncilGPT routes work to capabilities the firm has approved.',
      'Provider selection and data-handling configuration are set at deployment, per firm.',
      'Firms can require providers and configurations that exclude client data from model training.',
    ],
  },
  {
    icon: UserCheck,
    t: 'Human checkpoints',
    d: 'Require named approval before consequential external or irreversible actions.',
    how: [
      'Each checkpoint shows what will happen, to whom, which conclusions it relies on and whether it can be undone.',
      'Approvals are attributed to a named lawyer and recorded with the version of the work product approved.',
      'Returning work to Nyaya Setu sends nothing and keeps the draft in the matter.',
    ],
  },
  {
    icon: History,
    t: 'Auditable activity',
    d: 'Record material system actions, source use, work-product versions and approvals.',
    how: [
      'Material events are written to an append-only log that clients cannot edit or delete.',
      'Each event is hash-chained to the one before it, so later alteration is detectable.',
      'The matter record is designed to be exported for internal review, insurers or regulators.',
    ],
  },
];

const STATUS: { k: string; v: string; tone: 'ok' | 'run' | 'muted' }[] = [
  { k: 'SOC 2', v: 'In preparation', tone: 'run' },
  { k: 'ISO/IEC 27001', v: 'Planned', tone: 'muted' },
  { k: 'Data processing agreement', v: 'On request for evaluations', tone: 'ok' },
];

const toneCls = {
  ok: 'bg-ok-soft text-ok',
  run: 'bg-run-soft text-run',
  muted: 'bg-foreground/[0.05] text-muted-foreground',
};

function Block({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 grid gap-4 border-t border-foreground/[0.08] py-10 md:grid-cols-12 md:gap-8">
      <h2 id={`${id}-title`} className="text-[18px] font-medium tracking-[-0.01em] md:col-span-4">{title}</h2>
      <div className="space-y-3 text-[15.5px] leading-relaxed text-foreground/80 md:col-span-8">{children}</div>
    </section>
  );
}

export default function SecurityPage() {
  return (
    <>
      <section aria-labelledby="sec-title" className="bg-[oklch(0.2_0.012_165)] py-16 text-[oklch(0.96_0.004_85)] sm:py-24">
        <Container>
          <p className="mb-5 flex items-center gap-2.5 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-white/55">
            <span aria-hidden className="h-px w-5 bg-current opacity-50" />
            Security &amp; Data Controls
          </p>
          <h1 id="sec-title" className="max-w-[18ch] text-balance font-serif text-[40px] leading-[1.04] tracking-[-0.02em] sm:text-[60px]">
            Control is part of the architecture.
          </h1>
          <p className="mt-6 max-w-[60ch] text-[17px] leading-relaxed text-white/65">
            CouncilGPT is being built for legal teams that cannot treat confidentiality, access and auditability as optional
            features. This page describes how the product is designed and where our assurance program stands today.
          </p>
        </Container>
      </section>

      <section aria-labelledby="controls-title" className="py-16 sm:py-20">
        <Container>
          <Eyebrow>Five controls</Eyebrow>
          <h2 id="controls-title" className="max-w-[26ch] text-[30px] font-medium leading-tight tracking-[-0.025em] sm:text-[38px]">
            Built into how work is executed, not added afterwards.
          </h2>
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {CONTROLS.map((c) => (
              <article key={c.t} className="rounded-2xl border border-foreground/[0.08] bg-card p-6">
                <c.icon className="size-5 text-primary" aria-hidden />
                <h3 className="mt-5 text-[18px] font-medium">{c.t}</h3>
                <p className="mt-1.5 text-[14.5px] text-muted-foreground">{c.d}</p>
                <ul className="mt-5 space-y-2.5 border-t border-foreground/[0.07] pt-5">
                  {c.how.map((h) => (
                    <li key={h} className="flex gap-2.5 text-[14px] leading-relaxed text-foreground/80">
                      <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-primary" />
                      {h}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </Container>
      </section>

      <section aria-label="Assurance and policies" className="pb-20">
        <Container>
          <Block id="status" title="Assurance status">
            <p>
              We do not display certification badges until an audit is complete and a report can be shared. Current status:
            </p>
            <dl className="mt-4 divide-y divide-foreground/[0.07] rounded-xl border border-foreground/[0.08] bg-card">
              {STATUS.map((s) => (
                <div key={s.k} className="flex flex-col gap-1.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="text-[14.5px] text-foreground">{s.k}</dt>
                  <dd><span className={cn('inline-flex rounded-full px-2.5 py-1 text-[12px] font-medium', toneCls[s.tone])}>{s.v}</span></dd>
                </div>
              ))}
            </dl>
          </Block>

          <Block id="privacy" title="Privacy & data handling">
            <p>
              Client documents and work product stay inside the matter they belong to. Retention periods, regional processing and
              deletion are configured per firm as part of deployment.
            </p>
            <p>
              Deployments are designed to serve legal teams in the United States and India, with region-aware data and policy
              controls.
            </p>
          </Block>

          <Block id="subprocessors" title="Subprocessors">
            <p>
              The subprocessors used in a deployment — including model providers and hosting — are listed in the data processing
              documentation provided during evaluation.
            </p>
          </Block>

          <Block id="data-processing" title="Data processing">
            <p>
              A data processing agreement is available on request for evaluation and pilots. Contact us through the{' '}
              <Link href="/demo" className="text-primary underline underline-offset-4">demo request form</Link> and note that you need it.
            </p>
          </Block>

          <Block id="responsible-ai" title="Responsible AI">
            <p>
              CouncilGPT is software for legal professionals. AI-generated output may contain errors and requires appropriate
              professional review. CouncilGPT does not provide legal advice.
            </p>
            <p>
              The product is designed to make review practical: sources are labeled by type, quoted language is checked against
              the cited document, model inference is marked as inference, and consequential actions wait for a named lawyer.
            </p>
          </Block>

          <Block id="legal" title="Terms & policies">
            <p>
              Terms of service, the privacy policy and the cookie policy are provided with evaluation and pilot agreements while
              CouncilGPT is in early access. The marketing site does not use third-party analytics or advertising cookies.
            </p>
          </Block>

          <div className="mt-6 flex flex-col items-start gap-4 border-t border-foreground/[0.08] pt-10 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-[52ch] text-[15.5px] text-muted-foreground">
              Security review in progress at your firm? We will walk your team through the controls on a live matter.
            </p>
            <PrimaryCta href="/demo?topic=security">Talk to our team</PrimaryCta>
          </div>
        </Container>
      </section>
    </>
  );
}
