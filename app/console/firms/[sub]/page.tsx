import { ConsoleFirm } from '@/components/os/console/firm';
export default async function Page({ params }: { params: Promise<{ sub: string }> }) {
  const { sub } = await params;
  return <ConsoleFirm sub={sub} />;
}
