import { handle, HttpError } from '@/lib/os/server';
import { CustomerTarget, verifyCustomer } from '@/lib/os/type3-customer';
import { requireConsoleAdmin } from '../../_auth';
export const POST = handle(async (req: Request) => {
  await requireConsoleAdmin(req);
  const parsed = CustomerTarget.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Invalid customer project, account or placement');
  return Response.json(await verifyCustomer(parsed.data));
});
