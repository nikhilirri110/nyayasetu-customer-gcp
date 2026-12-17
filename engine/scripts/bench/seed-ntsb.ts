// Seed the REAL public NTSB docket for the March 18, 2018 Uber ATG crash in
// Tempe, Arizona (HWY18MH010) as a matter in the local v5 PocketBase, and
// index it through the real ingestion path. Public domain (US government
// work), downloaded from data.ntsb.gov/Docket/?NTSBNumber=HWY18MH010.
//
// The NTSB final board report and crash summary are the benchmark's answer
// key and are NOT loaded. Neither are the two long Uber safety publications
// (marketing and a post-crash review), drawings, photos or scanned forms.
//
//   npx tsx scripts/bench/seed-ntsb.ts <firm id> <team user id>
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../../src/pb.js';
import { ingestSource } from '../../src/capabilities/ingest.js';

const ROOT = fileURLToPath(new URL('../../../benchmarking/graph-bench/', import.meta.url));
const DOCKET = join(ROOT, 'docket');
export const NUMBER = 'BENCH-NTSB-HWY18MH010';

// [file, title, folder, doc_type]
export const CORPUS: [string, string, string, string][] = [
  ['Preliminary Report-Master.PDF', 'NTSB Preliminary Report', 'Investigation', 'Report'],
  ['Vehicle Automation Report-Master.PDF', 'Vehicle Automation Report', 'Vehicle', 'Report'],
  ['Vehicle Factors Group Chariman\'s Factual Report-Master.PDF', 'Vehicle Factors Group Factual Report', 'Vehicle', 'Report'],
  ['Vehicle Attachment - AV Sensors Scheduled Recalibration-Master.PDF', 'AV Sensors Scheduled Recalibration', 'Vehicle', 'Record'],
  ['Vehicle Attachment - Bosch Crash Data Retrieval Report-Master.PDF', 'Bosch Crash Data Retrieval Report', 'Vehicle', 'Data'],
  ['Vehicle Attachment - Driver Inspection Record-Master.PDF', 'Driver Inspection Record', 'Vehicle', 'Record'],
  ['Vehicle Attachment _ Tire Replacement Work Order #5683-Master.PDF', 'Tire Replacement Work Order 5683', 'Vehicle', 'Record'],
  ['Vehicle Attachment _ Volvo EDR Data-Master.PDF', 'Volvo EDR Data', 'Vehicle', 'Data'],
  ['Onboard Image and Data Recorder - Group Chairman\'s Factual Report-Master.PDF', 'Onboard Image and Data Recorder Factual Report', 'Vehicle', 'Report'],
  ['Highway Group Factual Report-Master.PDF', 'Highway Group Factual Report', 'Highway', 'Report'],
  ['Highway Attachment - Traffic Counts and Accident History-Master.PDF', 'Traffic Counts and Accident History', 'Highway', 'Data'],
  ['Highway Attachment - Lighting Specifications-Master.PDF', 'Lighting Specifications', 'Highway', 'Specification'],
  ['Highway Attachment - 2016 Power Point Presentation to Tempe City Council on LED Lighting-Master.PDF', '2016 Tempe City Council LED Lighting Presentation', 'Highway', 'Presentation'],
  ['Operations Factors Group Chairman\'s  Factual Report-Master.PDF', 'Operations Factors Group Factual Report', 'Operations', 'Report'],
  ['Operations Attachment - Uber Tiered Infraction Policy-Master.PDF', 'Uber Tiered Infraction Policy', 'Operations', 'Policy'],
  ['Operations Attachment - Letter From Arizonia Governor dated March 26, 2018-Master.PDF', 'Letter from the Arizona Governor, March 26, 2018', 'Operations', 'Correspondence'],
  ['Operations Attachment - Pennsylvania Department of Transportation Automated Vehicle Testing Guidance-Master.PDF', 'PennDOT Automated Vehicle Testing Guidance', 'Operations', 'Guidance'],
  ['Human Performance Factual-Master.PDF', 'Human Performance Group Factual Report', 'Human performance', 'Report'],
  ['Human Performance Attachment - Arizona Adjudication Criteria-Master.PDF', 'Arizona Adjudication Criteria', 'Human performance', 'Guidance'],
  ['Human Performance Attachment - Uber ATG Vehicle Operator Interview-Master.PDF', 'Vehicle Operator Interview', 'Human performance', 'Interview'],
  ['Human Performance Attachment - Uber ATG Vehicle Operator Mobile Phone Records-Master.PDF', 'Vehicle Operator Mobile Phone Records', 'Human performance', 'Records'],
  ['Human Performance Attachment - Uber ATG Mobile Phone and Driving Time Policies-Master.PDF', 'Uber ATG Mobile Phone and Driving Time Policies', 'Human performance', 'Policy'],
  ['Human Performance Attachment - Uber ATG Mobile Device Policy Infractions-Master.PDF', 'Uber ATG Mobile Device Policy Infractions', 'Human performance', 'Records'],
  ['Human Performance Attachment - Uber ATG Vehicle Operator Duties-Master.PDF', 'Uber ATG Vehicle Operator Duties', 'Human performance', 'Policy'],
  ['Human Performance Attachment - Uber ATG Vehicle Operator Hand and Foot Hovering Procedures-Master.PDF', 'Uber ATG Hand and Foot Hovering Procedures', 'Human performance', 'Policy'],
  ['Uber ATG Party Submission to the National Transportation Safety Board-Master.PDF', 'Uber ATG Party Submission', 'Party submissions', 'Submission'],
  ['Volvo Cars Party Submission-Master.PDF', 'Volvo Cars Party Submission', 'Party submissions', 'Submission'],
  ['Volvo XC90 Testing by Thatcham Research-Master.PDF', 'Volvo XC90 Testing by Thatcham Research', 'Party submissions', 'Report'],
  ['NTSB Technical Review Letters to Party Representatives-Master.PDF', 'NTSB Technical Review Letters to Parties', 'Investigation', 'Correspondence'],
];

async function main() {
  const [firm, user] = process.argv.slice(2);
  if (!firm || !user) { console.error('usage: seed-ntsb.ts <firm> <user>'); process.exit(1); }
  const pb = await db();
  let matter = await pb.collection('matters').getFirstListItem<any>(pb.filter('firm = {:f} && number = {:n}', { f: firm, n: NUMBER })).catch(() => null);
  if (!matter) {
    matter = await pb.collection('matters').create({
      firm, name: 'Tempe AV Crash (NTSB public record)', number: NUMBER, practice: 'Litigation', matter_type: 'Vehicular homicide defense and civil liability', jurisdictions: ['Arizona'], region: 'US',
      classification: 'internal', status: 'active', phase: 'Investigation', team: [user], responsible_partner: user, created_by: user, lisa_state: 'idle',
      objective: 'Assess the criminal exposure of the Uber ATG vehicle operator and the civil liability of Uber ATG for the March 18, 2018 fatal crash on N. Mill Avenue, Tempe, Arizona, using the NTSB public docket (HWY18MH010).',
      summary: 'Benchmark matter built from the real public NTSB docket HWY18MH010. An Uber ATG test vehicle operating in autonomous mode struck and killed a pedestrian walking a bicycle across N. Mill Avenue in Tempe on March 18, 2018.',
      execution_policy: { class_0: 'automatic', class_1: 'automatic', class_2: 'automatic', class_3: 'approval', class_4: 'blocked' },
      client_ai_policy: { ai_permitted: 'yes', residency: 'United States' },
    });
    console.log('created matter', matter.id);
  }
  const rows: any[] = [];
  for (const [file, title, folder, doc_type] of CORPUS) {
    const path = join(DOCKET, file);
    if (!existsSync(path)) throw new Error(`missing ${file}; download the docket first`);
    const buf = readFileSync(path);
    let src = await pb.collection('sources').getFirstListItem<any>(pb.filter('matter = {:m} && filename = {:f}', { m: matter.id, f: file })).catch(() => null);
    if (!src) {
      const fd = new FormData();
      const fields: Record<string, string> = { matter: matter.id, title, filename: file, folder, kind: 'litigation', doc_type, summary: '', status: 'queued', origin: 'upload', trust: 'untrusted', version: 'v1', version_no: '1', received_at: new Date().toISOString(), uploaded_by: user };
      for (const [k, v] of Object.entries(fields)) fd.append(k, v);
      fd.append('file', new Blob([buf], { type: 'application/pdf' }), file.replace(/[#']/g, ''));
      src = await pb.collection('sources').create(fd);
    }
    const row: any = { file, title, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), source: src.id };
    if (src.status !== 'indexed') {
      const t = Date.now();
      try { const r = await ingestSource(src, firm); Object.assign(row, { chars: r.chars, segments: r.segments, ms: Date.now() - t, status: 'indexed' }); }
      catch (e: any) { Object.assign(row, { ms: Date.now() - t, status: 'failed', error: String(e?.message || e) }); }
      console.log(row.status, title, row.segments ?? '', 'sections', row.ms, 'ms');
    } else row.status = 'already indexed';
    rows.push(row);
  }
  mkdirSync(join(ROOT, 'runs'), { recursive: true });
  writeFileSync(join(ROOT, 'runs', `ingest-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify({ matter: matter.id, number: NUMBER, at: new Date().toISOString(), sources: rows }, null, 2));
  console.log('matter', matter.id);
  process.exit(0);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
