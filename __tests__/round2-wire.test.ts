import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUND2_WIRE, HEARING_OUTCOME_IDS, OUR_SIDE_IDS } from '@/lib/os/round2-wire';
import { HEARING_OUTCOME_IDS as JOURNEY_OUTCOMES, JOURNEY_KINDS, MANUAL_KINDS } from '@/lib/os/journey';
import { NOTE_KINDS } from '@/lib/os/notes';
import { DISPOSALS, FOLLOWUP_KINDS, RESULTS } from '@/lib/os/limitation-rules';
import { PORTALS } from '@/lib/os/portals';
import { OUTCOMES as WEB_OUTCOMES } from '@/components/os/hearing/outcomes';
import { DISPOSALS as WEB_DISPOSALS, FOLLOWUP_LABEL, OUR_SIDES as WEB_SIDES, RESULTS as WEB_RESULTS } from '@/components/os/closing/closing';
import { PORTALS as WEB_PORTALS } from '@/components/os/portals/portals';
import { EVENT_KINDS } from '@/components/os/round2-types';

// Round 2 wire values are defined once (lib/os/round2-wire.ts). The web
// imports them; the phone mirrors them and checks its constants against
// os-mobile/test/fixtures/round2_wire.json, which is this object as JSON.
// After changing a list: UPDATE_WIRE=1 npx vitest run __tests__/round2-wire.test.ts
const FIXTURE = join(__dirname, '..', 'os-mobile', 'test', 'fixtures', 'round2_wire.json');
const json = `${JSON.stringify(ROUND2_WIRE, null, 2)}\n`;

describe('round 2 wire values', () => {
  it('the phone fixture is the server list', () => {
    if (process.env.UPDATE_WIRE === '1') writeFileSync(FIXTURE, json);
    expect(readFileSync(FIXTURE, 'utf8').replace(/\r\n/g, '\n')).toBe(json);
  });

  it('the server modules use the one list', () => {
    expect(JOURNEY_OUTCOMES).toEqual(HEARING_OUTCOME_IDS);
    expect(JOURNEY_KINDS).toEqual(ROUND2_WIRE.journey_kinds);
    expect(MANUAL_KINDS).toEqual(ROUND2_WIRE.journey_manual_kinds);
    expect([...NOTE_KINDS]).toEqual(ROUND2_WIRE.note_kinds);
    expect(ROUND2_WIRE.disposals).toEqual([...DISPOSALS]);
    expect(ROUND2_WIRE.results).toEqual([...RESULTS]);
    expect(ROUND2_WIRE.followup_kinds).toEqual([...FOLLOWUP_KINDS]);
    expect(ROUND2_WIRE.portal_ids).toEqual(PORTALS.map((p) => p.id));
  });

  it('the migrations hold the same values', () => {
    const core = readFileSync(join(__dirname, '..', 'infra', 'v5', 'pocketbase', 'pb_migrations', '1790003000_round2_core.js'), 'utf8');
    const closing = readFileSync(join(__dirname, '..', 'infra', 'v5', 'pocketbase', 'pb_migrations', '1790003010_round2_closing_portals.js'), 'utf8');
    const arr = (src: string, re: RegExp) => JSON.parse(String(re.exec(src)?.[1]).replace(/'/g, '"'));
    expect(arr(core, /const EVENT_KINDS = (\[[^\]]*\])/)).toEqual(ROUND2_WIRE.journey_kinds);
    expect(arr(core, /name: 'source', type: 'select', maxSelect: 1, values: (\[[^\]]*\])/)).toEqual(ROUND2_WIRE.journey_sources);
    expect(arr(core, /name: 'status', type: 'select', maxSelect: 1, values: (\[[^\]]*\]), required: true }/)).toEqual(ROUND2_WIRE.journey_statuses);
    expect(arr(core, /name: 'kind', type: 'select', maxSelect: 1, values: (\['note'[^\]]*\])/)).toEqual(ROUND2_WIRE.note_kinds);
    expect(arr(closing, /const ACK_KINDS = (\[[^\]]*\])/)).toEqual(ROUND2_WIRE.ack_kinds);
    expect(arr(closing, /values: (\['pending'[^\]]*\])/)).toEqual(ROUND2_WIRE.ack_statuses);
  });

  it('the web screens offer exactly the server values', () => {
    expect(WEB_OUTCOMES.map((o) => o.id)).toEqual(HEARING_OUTCOME_IDS);
    expect(WEB_DISPOSALS.map(([id]) => id)).toEqual(ROUND2_WIRE.disposals);
    expect(WEB_RESULTS.map(([id]) => id)).toEqual(ROUND2_WIRE.results);
    expect(WEB_SIDES.map(([id]) => id)).toEqual(OUR_SIDE_IDS);
    expect(Object.keys(FOLLOWUP_LABEL).sort()).toEqual([...ROUND2_WIRE.followup_kinds].sort());
    expect(WEB_PORTALS.map((p) => p.id)).toEqual(ROUND2_WIRE.portal_ids);
    expect([...EVENT_KINDS]).toEqual(ROUND2_WIRE.journey_kinds);
  });
});
