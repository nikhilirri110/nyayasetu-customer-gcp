import { Type3UpdateReview } from '@/components/os/type3-update-review';

export const metadata = { title: 'Review Nyaya Setu update', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function FirmUpdateReviewPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = '' } = await searchParams;
  return <Type3UpdateReview token={token} />;
}
