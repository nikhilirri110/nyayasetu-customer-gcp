import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { handle, zodMessage } from '@/lib/os/server';

// A request that fails validation gets plain words, never the schema's JSON.
describe('validation errors in plain words', () => {
  const Body = z.object({ name: z.string().min(2), code: z.string().min(4).optional(), number: z.string().min(1), court_code: z.enum(['TSHC', 'APHC']).optional(), gaps: z.array(z.string()).min(1) });
  const fail = (v: unknown) => { const r = Body.safeParse(v); if (r.success) throw new Error('parsed'); return zodMessage(r.error as any); };

  it('names the field and what to do', () => {
    expect(fail({ name: 'Ravi v. State', number: '', gaps: ['a'] })).toBe('Add the matter number.');
    expect(fail({ name: 'Ravi', number: '1', gaps: ['a'], code: 'ab' })).toBe('The code needs at least 4 characters.');
    expect(fail({ number: '1', gaps: ['a'] })).toBe('Add the matter name.');
    expect(fail({ name: 'Ravi', number: '1', gaps: [], court_code: 'X' })).toMatch(/Choose one of the options for the court\.|Add at least one to the questions\./);
  });

  it('the route wrapper answers 400 with the plain message', async () => {
    const route = handle(async () => { Body.parse({ name: 'Ravi v. State', number: '', gaps: ['a'] }); return Response.json({}); });
    const res = await route();
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Add the matter number.');
    expect(body.error).not.toMatch(/too_small|origin|\[/);
  });
});
