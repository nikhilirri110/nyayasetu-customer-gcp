// (server-only) Intake is for people who can open matters.
import type PocketBase from 'pocketbase';
import { HttpError, requireUser } from '@/lib/os/server';
import { terms, serverCountry } from '@/lib/os/country';
import { localDate, validTz } from '@/lib/os/schedule-time';
import type { UserRecord } from '@/lib/os/types';

export async function requireIntakeUser(req: Request) {
  const r = await requireUser(req);
  if (!['partner', 'associate', 'admin'].includes(r.user.role)) throw new HttpError(403, `Only lawyers and administrators open ${terms().matters}`);
  return r;
}

/**
 * What Nyaya Setu needs to fill the new-matter form: the firm's clients, people and
 * playbooks (exact option text), the site's practices and matter types, and the
 * lawyer's local date. Filtered by firm explicitly: with an integration token
 * `pb` is the superuser client.
 */
export async function intakeContext(user: UserRecord, pb: PocketBase) {
  const [clients, people, playbooks, firm] = await Promise.all([
    pb.collection('clients').getFullList({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,name,ai_policy', sort: 'name' }),
    pb.collection('users').getFullList({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,name,role', sort: 'name' }),
    pb.collection('playbooks').getFullList({ filter: pb.filter('firm = {:f}', { f: user.firm }), fields: 'id,name,practice', sort: 'name' }),
    pb.collection('firms').getOne(user.firm, { fields: 'name' }).catch(() => null),
  ]);
  return {
    clients,
    input: {
      // The lawyer's local date: the model derives deadlines and limitation periods from it.
      today: localDate(new Date(), validTz(user.timezone)),
      firm_name: (firm as any)?.name as string | undefined,
      options: {
        clients: clients.map((c: any) => c.name as string),
        people: people.map((p: any) => ({ name: p.name as string, role: p.role as string })),
        playbooks: playbooks.map((p: any) => ({ name: p.name as string, practice: p.practice as string })),
        practices: serverCountry().practices, matter_types: serverCountry().matterTypes, residency: serverCountry().residencyOptions,
      },
    },
  };
}
