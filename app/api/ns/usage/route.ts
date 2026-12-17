// GET /api/ns/usage (console only): this month's numbers for the console.
// Counts and costs only, never case content.
import { adminPb, handle } from '@/lib/os/server';
import { firmCounts, firmUsage } from '@/lib/os/platform-usage';
import { firmHold } from '@/lib/os/license-server';
import { istToday } from '@/lib/os/license';
import { requireConsoleKey } from '../_lib';

export const GET = handle(async (req: Request) => {
  requireConsoleKey(req);
  const pb = await adminPb();
  const firm = (await pb.collection('firms').getList<any>(1, 1, { sort: 'created' })).items[0];
  if (!firm) return Response.json({ firm: null });
  const [usage, counts, hold] = await Promise.all([firmUsage(firm.id), firmCounts(firm.id), firmHold(firm.id)]);
  return Response.json({
    firm: firm.id, name: firm.name, month: istToday().slice(0, 7), seats: firm.seats,
    spent_usd: Math.round(hold.spentUsd * 100) / 100, cap_usd: hold.capUsd, hold: hold.hold, hold_message: hold.message,
    model_calls: usage.mtd.modelCalls, ai_usd: usage.mtd.aiUsd, voice_minutes: usage.mtd.voiceMin, transcribe_minutes: usage.mtd.transcribeMin,
    active_people: counts.people, invited: counts.invited, cases: counts.matters, documents: counts.sources,
  });
});
