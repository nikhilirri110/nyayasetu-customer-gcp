import Link from 'next/link';
import { Container } from './primitives';
import { Wordmark } from './wordmark';

const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Intake', href: '/#how' },
      { label: 'Document review', href: '/#how' },
      { label: 'Issues and judgment', href: '/#how' },
      { label: 'Work product', href: '/#how' },
    ],
  },
  {
    title: 'Practices',
    links: [
      { label: 'Corporate and M&A', href: '/#practices' },
      { label: 'Commercial contracts', href: '/#practices' },
      { label: 'Litigation', href: '/#practices' },
      { label: 'Employment', href: '/#practices' },
    ],
  },
  {
    title: 'Trust',
    links: [
      { label: 'Security', href: '/security' },
      { label: 'Privacy', href: '/security#privacy' },
      { label: 'Subprocessors', href: '/security#subprocessors' },
      { label: 'Responsible AI', href: '/security#responsible-ai' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'Book a demo', href: '/demo' },
      { label: 'Sign in', href: '/login' },
      { label: 'Terms', href: '/security#legal' },
    ],
  },
];

export function MarketingFooter() {
  return (
    <footer className="border-t border-foreground/[0.07] bg-paper pb-28 pt-16 sm:pb-12">
      <Container>
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)]">
          <div className="max-w-sm">
            <Wordmark />
            <p className="mt-5 text-[14px] leading-relaxed text-muted-foreground">
              The AI legal agent for law firms. Nyaya Setu works inside the matter; lawyers keep the judgment.
            </p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
            {COLUMNS.map((col) => (
              <div key={col.title}>
                <p className="text-[12px] font-medium text-foreground">{col.title}</p>
                <ul className="mt-4 space-y-2.5">
                  {col.links.map((l) => (
                    <li key={l.label}>
                      <Link href={l.href} className="rounded-sm text-[13.5px] text-muted-foreground transition-colors hover:text-foreground">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="mt-16 flex flex-col gap-4 border-t border-foreground/[0.07] pt-6 text-[12.5px] leading-relaxed text-muted-foreground md:flex-row md:items-start md:justify-between">
          <p className="max-w-[72ch]">
            CouncilGPT is software for legal professionals. AI-generated output may contain errors and requires appropriate
            professional review. CouncilGPT does not provide legal advice.
          </p>
          <p className="shrink-0">© {new Date().getFullYear()} CouncilGPT</p>
        </div>
      </Container>
    </footer>
  );
}
