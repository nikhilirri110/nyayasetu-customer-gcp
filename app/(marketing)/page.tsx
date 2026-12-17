import type { Metadata } from 'next';
import { Hero } from '@/components/marketing/home/hero';
import { Statement, Tour } from '@/components/marketing/home/product';
import { FinalCta, Overnight, Practices, Security, Trust } from '@/components/marketing/home/sections';

const title = 'CouncilGPT | The AI legal agent for law firms';
const description =
  'CouncilGPT gives mid-size and boutique law firms Nyaya Setu, an AI legal agent that works inside the matter: intake from the client call, document review, issue registers and drafting, with every quote verified and every consequential decision left to a lawyer.';

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  keywords: [
    'legal AI for law firms',
    'AI for lawyers',
    'AI legal agent',
    'legal document review',
    'M&A diligence AI',
    'legal intake AI',
    'law firm AI platform',
    'legal drafting AI',
  ],
  alternates: { canonical: '/' },
  openGraph: { title, description, type: 'website', siteName: 'CouncilGPT', images: [{ url: '/marketing/product/issue-playbook.webp', width: 2880, height: 1800 }] },
  twitter: { card: 'summary_large_image', title, description },
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'CouncilGPT',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web',
  description,
  audience: { '@type': 'Audience', audienceType: 'Law firms' },
};

export default function MarketingHome() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Hero />
      <Statement />
      <Tour />
      <Trust />
      <Overnight />
      <Practices />
      <Security />
      <FinalCta />
    </>
  );
}
