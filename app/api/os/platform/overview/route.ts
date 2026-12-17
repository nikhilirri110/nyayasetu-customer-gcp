// GET /api/os/platform/overview: every firm with its subscription, seats, counts
// and month-to-date usage, platform totals and a 30-day series.
import { handle } from '@/lib/os/server';
import { modelProcessing, requirePlatform } from '@/lib/os/platform';
import { platformOverview } from '@/lib/os/platform-usage';
import { serverCountry } from '@/lib/os/country';

export const GET = handle(async (req: Request) => {
  await requirePlatform(req);
  const c = serverCountry();
  return Response.json({ ...(await platformOverview()), site: { country: c.code, name: c.name, models: modelProcessing() } });
});
