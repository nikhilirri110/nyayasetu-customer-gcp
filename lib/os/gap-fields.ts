// (server-only) An answer to one of Nyaya Setu's open questions ("gaps"), written
// where it belongs: the conversation's extraction always, and the matter or
// its client when the question has a home there (case numbers, court, CNR, the
// client's phone and email). One mapping for every way an answer arrives: the
// advocate typing it (answerGap) and the client saying it on a call Nyaya Setu made
// (client-calls.ts), so the two never disagree about where a value goes.
import type PocketBase from 'pocketbase';
import { normaliseCaseNumber } from './causelist';
import { sitePhone } from './phone/numbers';

export const COURT_FROM_TEXT = (t: string): 'TSHC' | 'APHC' | 'other' => (/telangana|\btshc\b/i.test(t) ? 'TSHC' : /andhra|\baphc\b/i.test(t) ? 'APHC' : 'other');

/** A 16 character eCourts CNR ("TSHC01-234567-2026" -> "TSHC012345672026"), or ''. */
export function cleanCnr(raw: string): string {
  const c = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{16}$/.test(c) ? c : '';
}

export interface GapWrite {
  /** The answer as it should read (a phone in E.164, a case number normalised). */
  value: string;
  /** Matter fields: case_numbers is one number to add, the rest are values to set. */
  matter: { case_number?: string; court_code?: 'TSHC' | 'APHC' | 'other'; cnr?: string };
  client: { phone?: string; email?: string };
  /** The conversation's extraction with the answer in it. */
  extraction: (x: Record<string, any>) => Record<string, any>;
}

/**
 * Where an answer to a question about `field` goes. `quote` is the words it
 * came from (the advocate's own, or the client's on a call); `sourceName` says
 * whose they are. Returns a reason instead when the answer cannot be right
 * (a phone number that is not one).
 */
export function gapWrite(field: string, text: string, o: { quote: string; source: string; sourceName: string; question?: string }): GapWrite | string {
  const t = String(text || '').trim();
  const out: GapWrite = { value: t, matter: {}, client: {}, extraction: (x) => x };
  switch (field) {
    case 'client_phone': {
      const phone = sitePhone(t);
      if (!phone) return 'That phone number does not look right. Give the mobile number, e.g. 98765 43210';
      out.value = phone;
      out.client.phone = phone;
      out.extraction = (x) => ({ ...x, client_phone: phone });
      return out;
    }
    case 'client_email': {
      const email = t.toLowerCase();
      if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) out.client.email = email;
      out.value = email;
      out.extraction = (x) => ({ ...x, client_email: email });
      return out;
    }
    case 'case_numbers': {
      const n = normaliseCaseNumber(t) || '';
      if (n) out.matter.case_number = n;
      out.extraction = (x) => ({ ...x, case_numbers: [...new Set([...(Array.isArray(x.case_numbers) ? x.case_numbers : []), n || t])] });
      return out;
    }
    case 'court': {
      const code = COURT_FROM_TEXT(t);
      out.matter.court_code = code;
      out.extraction = (x) => ({ ...x, court: t, court_code: code });
      return out;
    }
    case 'cnr': {
      const cnr = cleanCnr(t);
      if (cnr) { out.matter.cnr = cnr; out.value = cnr; }
      out.extraction = (x) => ({ ...x, cnr: cnr || t.toUpperCase().replace(/[^A-Z0-9]/g, '') });
      return out;
    }
    case 'case_type': case 'counterparty':
      out.extraction = (x) => ({ ...x, [field]: t });
      return out;
    default:
      // An intake field (client_name, matter_number...) or a fact the case needs.
      out.extraction = (x) => {
        const fields = (Array.isArray(x.fields) ? x.fields : []).filter((f: any) => f.field !== field);
        fields.push({ field, value: t, confidence: 'high', source: o.source, source_name: o.sourceName, quote: o.quote });
        const facts = ['client_name', 'matter_name', 'matter_number'].includes(field) || !o.question
          ? x.facts
          : [...(Array.isArray(x.facts) ? x.facts : []), `${o.question.replace(/\?$/, '')}: ${t}`].slice(-30);
        return { ...x, fields, ...(facts ? { facts } : {}) };
      };
      return out;
  }
}

/**
 * Write an answer's matter and client fields. `onlyEmpty`: fill a field only
 * when the record has nothing there (a client's answer on a call never
 * overwrites what the office already has); a case number is always added to
 * the list, never replacing one. Returns the fields written.
 */
export async function writeGapToRecords(pb: PocketBase, w: GapWrite, target: { matter: string; client?: string }, onlyEmpty: boolean): Promise<string[]> {
  const written: string[] = [];
  const mp: Record<string, unknown> = {};
  if (Object.keys(w.matter).length) {
    const m = await pb.collection('matters').getOne<any>(target.matter, { fields: 'id,case_numbers,court_code,cnr' });
    const have: string[] = Array.isArray(m.case_numbers) ? m.case_numbers : [];
    if (w.matter.case_number && !have.includes(w.matter.case_number)) mp.case_numbers = [...have, w.matter.case_number];
    if (w.matter.court_code && (!onlyEmpty || !m.court_code)) mp.court_code = w.matter.court_code;
    if (w.matter.cnr && (!onlyEmpty || !m.cnr)) mp.cnr = w.matter.cnr;
    if (Object.keys(mp).length) { await pb.collection('matters').update(target.matter, mp); written.push(...Object.keys(mp)); }
  }
  if (target.client && Object.keys(w.client).length) {
    const cl = await pb.collection('clients').getOne<any>(target.client, { fields: 'id,phone,email' });
    const cp: Record<string, unknown> = {};
    if (w.client.phone && (!onlyEmpty || !cl.phone)) cp.phone = w.client.phone;
    if (w.client.email && (!onlyEmpty || !cl.email)) cp.email = w.client.email;
    if (Object.keys(cp).length) { await pb.collection('clients').update(target.client, cp); written.push(...Object.keys(cp).map((k) => `client.${k}`)); }
  }
  return written;
}
