// Seed a firm's Library with US practice knowledge:
//  - firm playbooks, clauses, templates and checklists (scripts/library-us/*)
//  - official primary sources fetched live from government sites: eCFR regulations,
//    USCIS Policy Manual chapters, AAO, BIA and Supreme Court precedents, and current
//    USCIS and federal claim forms.
// Official texts are stored with their source URL and retrieval date; wording is
// verbatim, only em dash punctuation is normalised (see undash).
// Idempotent: playbooks upsert on name, clauses on key, documents on title.
//   npx tsx scripts/seed-us-library.ts --firm <slug> [--no-fetch]
import { db } from '../src/pb.js';
import { assertLocal } from '../src/config.js';
import { audit } from '../src/audit.js';
import { extract } from '../src/extract.js';
import { PLAYBOOKS as BASE_PLAYBOOKS } from './library-us/playbooks.js';
import { CLAUSES as BASE_CLAUSES } from './library-us/clauses.js';
import { TEMPLATES as BASE_TEMPLATES } from './library-us/templates.js';
import { IMM_PLAYBOOKS, IMM_CLAUSES, IMM_TEMPLATES } from './library-us/immigration-family.js';
import { PI_PLAYBOOKS, PI_CLAUSES, PI_TEMPLATES } from './library-us/personal-injury.js';

assertLocal();
const PLAYBOOKS = [...BASE_PLAYBOOKS, ...IMM_PLAYBOOKS, ...PI_PLAYBOOKS];
const CLAUSES = [...BASE_CLAUSES, ...IMM_CLAUSES, ...PI_CLAUSES];
const TEMPLATES = [...BASE_TEMPLATES, ...IMM_TEMPLATES, ...PI_TEMPLATES];
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const slug = arg('--firm');
const noFetch = process.argv.includes('--no-fetch');
if (!slug) { console.error('usage: --firm <slug> [--no-fetch]'); process.exit(2); }
const today = new Date().toISOString().slice(0, 10);
const UA = 'Mozilla/5.0 (Nyaya Setu library seed)';

type Official = { title: string; kind: 'guidance' | 'precedent' | 'form'; practice: string; summary: string; tags: string[]; url: string; get: () => Promise<{ text: string; file: Blob; filename: string }> };

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&#8217;/g, '’').replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”').replace(/&sect;/g, '§').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));

function ecfrXmlToText(xml: string): string {
  return decode(xml
    .replace(/<HEAD>([\s\S]*?)<\/HEAD>/g, '\n# $1\n')
    .replace(/<(HED|CAPTION)>([\s\S]*?)<\/\1>/g, '\n$2\n')
    .replace(/<\/TD>/g, ' | ').replace(/<\/TR>/g, '\n')
    .replace(/<\/P>|<\/FP>/g, '\n\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

let ecfrDates: Record<number, string> | null = null;
/** eCFR publishes each title up to a date that trails today by a day or two. */
async function ecfrDate(title: number): Promise<string> {
  if (!ecfrDates) {
    const j: any = await (await fetch('https://www.ecfr.gov/api/versioner/v1/titles.json', { headers: { 'User-Agent': UA } })).json();
    ecfrDates = Object.fromEntries(j.titles.map((t: any) => [t.number, t.up_to_date_as_of]));
  }
  return ecfrDates[title] || today;
}

function ecfr(title: number, part: number | string, section: string, slice?: [RegExp, RegExp]) {
  // An empty section fetches the whole part.
  const url = section ? `https://www.ecfr.gov/current/title-${title}/section-${section}` : `https://www.ecfr.gov/current/title-${title}/part-${part}`;
  return {
    url,
    get: async () => {
      const asOf = await ecfrDate(title);
      const r = await fetch(`https://www.ecfr.gov/api/versioner/v1/full/${asOf}/title-${title}.xml?part=${part}${section ? `&section=${section}` : ''}`, { headers: { 'Accept-Encoding': 'gzip', 'User-Agent': UA } });
      if (!r.ok) throw new Error(`eCFR ${section}: HTTP ${r.status}`);
      let xml = await r.text();
      if (slice) {
        const a = xml.search(slice[0]); const b = xml.search(slice[1]);
        if (a < 0 || b < 0 || b <= a) throw new Error(`eCFR ${section}: slice markers not found`);
        const head = (xml.match(/<HEAD>[\s\S]*?<\/HEAD>/) || [''])[0];
        xml = head + xml.slice(a, b);
      }
      const text = `Source: ${url} (official eCFR text, current as of ${asOf})\n\n${ecfrXmlToText(xml)}`;
      return { text, file: new Blob([text], { type: 'text/plain' }), filename: `${title}-CFR-${section || `part-${part}`}.txt` };
    },
  };
}

function policyManual(path: string) {
  const url = `https://www.uscis.gov/policy-manual/${path}`;
  return {
    url,
    get: async () => {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`Policy Manual ${path}: HTTP ${r.status}`);
      const html = await r.text();
      let main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
      main = main.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<nav[\s\S]*?<\/nav>/g, '');
      const body = decode(main
        .replace(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/g, (_m, l, t) => `\n${'#'.repeat(Number(l))} ${t.replace(/<[^>]+>/g, '').trim()}\n`)
        .replace(/<li[^>]*>/g, '\n- ').replace(/<\/(p|div|li|tr)>/g, '\n').replace(/<br\s*\/?>/g, '\n')
        .replace(/<[^>]+>/g, ''))
        .replace(/Content navigation tabs[\s\S]*?Updates \(\d+\)/, '')
        .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*(\n\s*)+/g, '\n\n').trim();
      const text = `Source: ${url} (USCIS Policy Manual, retrieved ${today})\n\n${body}`;
      return { text, file: new Blob([text], { type: 'text/plain' }), filename: `USCIS-PM-${path}.txt` };
    },
  };
}

function pdf(url: string, filename: string, maxChars = 400_000) {
  return {
    url,
    get: async () => {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`${filename}: HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      const ex = await extract(filename, buf);
      const text = `Source: ${url} (retrieved ${today})\n\n${ex.text.slice(0, maxChars)}`;
      return { text, file: new Blob([buf], { type: 'application/pdf' }), filename };
    },
  };
}

const OFFICIAL: Official[] = [
  { title: '8 CFR 214.2(h): Temporary employees (H-1B, H-2, H-3)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'H-1B'],
    summary: 'The DHS regulation governing H classifications: specialty occupation criteria, beneficiary qualifications, petition filing, amendments, extensions, cap registration and termination duties. Official eCFR text.',
    ...ecfr(8, 214, '214.2', [/<P>\(h\) <I>Temporary employees/, /<P>\(i\) <I>Representatives of information media/]) },
  { title: '8 CFR 214.2(l): Intracompany transferees (L-1)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'L-1'],
    summary: 'The DHS regulation for L-1A managers and executives and L-1B specialized knowledge employees, including blanket petitions and new-office rules. Official eCFR text.',
    ...ecfr(8, 214, '214.2', [/<P>\(l\) <I>Intracompany transferees/, /<P>\(m\) <I>Students in established vocational/]) },
  { title: '20 CFR 655.731: LCA wage requirements', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'LCA', 'wages'],
    summary: 'DOL rule on the H-1B required wage: actual and prevailing wage, payment for nonproductive time, authorized deductions and the ban on recouping petition fees. Official eCFR text.',
    ...ecfr(20, 655, '655.731') },
  { title: '20 CFR 656.17: PERM filing and recruitment', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'PERM'],
    summary: 'DOL rule for filing a permanent labor certification: mandatory recruitment steps and timing, job requirements, business necessity and experience gained with the employer. Official eCFR text.',
    ...ecfr(20, 656, '656.17') },
  { title: '8 CFR 204.5: Employment-based immigrant petitions', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'I-140', 'EB-1', 'EB-2', 'NIW'],
    summary: 'DHS rule for Form I-140 petitions: EB-1 extraordinary ability, outstanding researchers, multinational managers, EB-2 and national interest waivers, EB-3, and ability to pay. Official eCFR text.',
    ...ecfr(8, 204, '204.5') },
  { title: '8 CFR 245.1: Adjustment of status eligibility', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'I-485'],
    summary: 'Who may and may not adjust status to permanent residence, including the bars for unlawful status and unauthorized employment. Official eCFR text.',
    ...ecfr(8, 245, '245.1') },
  { title: '8 CFR 103.2: Filing and evidence (RFEs and NOIDs)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'RFE', 'deadlines'],
    summary: 'How USCIS benefit requests are filed and decided, including Requests for Evidence and Notices of Intent to Deny and the response periods (no extensions). Official eCFR text.',
    ...ecfr(8, 103, '103.2') },
  { title: '29 CFR 1625.22: Waivers of ADEA rights (OWBPA)', kind: 'guidance', practice: 'Employment', tags: ['official', 'eCFR', 'OWBPA', 'separation'],
    summary: 'EEOC rule on knowing and voluntary waivers of age-discrimination claims: required elements, consideration and revocation periods, and group program disclosures. Official eCFR text.',
    ...ecfr(29, 1625, '1625.22') },
  { title: 'USCIS Policy Manual: Extraordinary ability (EB-1A)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'EB-1'],
    summary: 'USCIS guidance on the extraordinary ability classification, the evidentiary criteria and the two-step final merits determination.',
    ...policyManual('volume-6-part-f-chapter-2') },
  { title: 'USCIS Policy Manual: Advanced degree, exceptional ability and NIW', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'EB-2', 'NIW'],
    summary: 'USCIS guidance on EB-2 advanced degree and exceptional ability petitions and the national interest waiver under Matter of Dhanasar.',
    ...policyManual('volume-6-part-f-chapter-5') },
  { title: 'USCIS Policy Manual: Adjustment of status, purpose and background', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'I-485'],
    summary: 'USCIS overview of adjustment of status under INA 245(a): eligibility, the discretionary nature of the benefit and the general requirements.',
    ...policyManual('volume-7-part-b-chapter-1') },
  { title: 'USCIS Policy Manual: Unlawful status bar, INA 245(c)(2)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'I-485', '245(k)'],
    summary: 'USCIS guidance on the bar for applicants in unlawful status or who failed to maintain status, and the exceptions.',
    ...policyManual('volume-7-part-b-chapter-3') },
  { title: 'USCIS Policy Manual: Practical training (OPT, STEM OPT, cap-gap)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'F-1', 'OPT'],
    summary: 'USCIS guidance on F-1 optional practical training, the STEM extension and cap-gap relief for students changing to H-1B.',
    ...policyManual('volume-2-part-f-chapter-5') },
  { title: 'Matter of Dhanasar, 26 I&N Dec. 884 (AAO 2016)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'AAO', 'NIW'],
    summary: 'Precedent decision setting the three-prong national interest waiver test: substantial merit and national importance, well positioned to advance the endeavor, and on balance beneficial to waive the job offer.',
    ...pdf('https://www.justice.gov/eoir/page/file/920996/download', 'Matter-of-Dhanasar-26-IN-Dec-884.pdf') },
  { title: 'Matter of Chawathe, 25 I&N Dec. 369 (AAO 2010)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'AAO', 'burden of proof'],
    summary: 'Precedent decision confirming that, except where a different standard is specified by law, a petitioner or applicant must prove eligibility by a preponderance of the evidence.',
    ...pdf('https://www.justice.gov/sites/default/files/eoir/legacy/2014/07/25/3700.pdf', 'Matter-of-Chawathe-25-IN-Dec-369.pdf') },
  { title: 'Matter of Simeio Solutions, LLC, 26 I&N Dec. 542 (AAO 2015)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'AAO', 'H-1B', 'amended petition'],
    summary: 'Precedent decision holding that moving an H-1B worker to a place of employment outside the area covered by the certified LCA is a material change requiring an amended or new petition.',
    ...pdf('https://www.justice.gov/sites/default/files/eoir/pages/attachments/2015/04/16/3832.pdf', 'Matter-of-Simeio-Solutions-26-IN-Dec-542.pdf') },
  { title: 'Form I-129, Petition for a Nonimmigrant Worker', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'H-1B', 'L-1'],
    summary: 'Current USCIS edition of Form I-129 with its supplements. Check the edition date on uscis.gov before filing.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/i-129.pdf', 'i-129.pdf', 60_000) },
  { title: 'Form I-140, Immigrant Petition for Alien Workers', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'I-140'],
    summary: 'Current USCIS edition of Form I-140. Check the edition date on uscis.gov before filing.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/i-140.pdf', 'i-140.pdf', 60_000) },
  { title: 'Form I-485, Application to Register Permanent Residence or Adjust Status', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'I-485'],
    summary: 'Current USCIS edition of Form I-485. Check the edition date on uscis.gov before filing.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/i-485.pdf', 'i-485.pdf', 60_000) },
  { title: 'Form G-28, Notice of Entry of Appearance as Attorney', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'G-28'],
    summary: 'Current USCIS edition of Form G-28, filed with each petition or application the firm represents.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/g-28.pdf', 'g-28.pdf', 60_000) },

  // Family-based, naturalization, asylum and removal defense.
  { title: '8 CFR 204.2(a): Petitions for a spouse', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'I-130', 'marriage'],
    summary: 'DHS rule for spousal immigrant petitions: required evidence, prior marriages, the five-year restriction, marriage during proceedings and the marriage fraud bar. Official eCFR text.',
    ...ecfr(8, 204, '204.2', [/<P>\(a\) <I>Petition for a spouse/, /<P>\(b\) <I>Petition by widow or widower/]) },
  { title: '8 CFR 213a.2: Affidavit of support (Form I-864)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'I-864'],
    summary: 'Who must file an affidavit of support, the income threshold, joint sponsors, and when the support obligation ends. Official eCFR text.',
    ...ecfr(8, '213a', '213a.2') },
  { title: '8 CFR 216.4: Joint petition to remove conditions (I-751)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'I-751', 'conditional residence'],
    summary: 'The 90-day filing window before the second anniversary, required evidence of the marriage, interviews, and termination for failure to file. Official eCFR text.',
    ...ecfr(8, 216, '216.4') },
  { title: '8 CFR 316.2: Naturalization eligibility', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'N-400'],
    summary: 'General naturalization requirements: permanent residence, five years of continuous residence, 30 months of physical presence, three months in the state or district and good moral character. Official eCFR text.',
    ...ecfr(8, 316, '316.2') },
  { title: '8 CFR 316.5: Residence for naturalization', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'N-400', 'continuous residence'],
    summary: 'How residence is determined and when absences of six months to one year, or one year or more, disrupt continuous residence. Official eCFR text.',
    ...ecfr(8, 316, '316.5') },
  { title: '8 CFR 316.10: Good moral character', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'N-400', 'good moral character'],
    summary: 'The statutory period, the permanent and period bars to good moral character, and the unlawful acts catch-all. Official eCFR text.',
    ...ecfr(8, 316, '316.10') },
  { title: '8 CFR 334.2: Filing the naturalization application', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'N-400', 'deadlines'],
    summary: 'Filing requirements and the rule allowing an application up to 90 days before the residence period is complete. Official eCFR text.',
    ...ecfr(8, 334, '334.2') },
  { title: '8 CFR 208.4: Filing the asylum application (one-year deadline)', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'asylum', 'I-589', 'deadlines'],
    summary: 'The one-year filing deadline, the changed and extraordinary circumstances exceptions, and where to file. Official eCFR text.',
    ...ecfr(8, 208, '208.4') },
  { title: '8 CFR 208.13: Establishing asylum eligibility', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'asylum'],
    summary: 'Burden of proof, past persecution and the presumption of future fear, well-founded fear, internal relocation and mandatory denials. Official eCFR text.',
    ...ecfr(8, 208, '208.13') },
  { title: '8 CFR 1003.23: Reopening or reconsideration before the immigration court', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'EOIR', 'motions', 'deadlines'],
    summary: 'Time and number limits for motions to reopen and reconsider before an immigration judge, and the exceptions (including in absentia orders). Official eCFR text.',
    ...ecfr(8, 1003, '1003.23') },
  { title: '8 CFR 1003.38: Appeals to the Board of Immigration Appeals', kind: 'guidance', practice: 'Immigration', tags: ['official', 'eCFR', 'EOIR', 'BIA', 'deadlines'],
    summary: 'Deadlines and requirements for a Notice of Appeal (Form EOIR-26) from an immigration judge decision. This period has changed recently: check the text before calendaring. Official eCFR text.',
    ...ecfr(8, 1003, '1003.38') },
  { title: 'USCIS Policy Manual: Family-based petitions, general eligibility', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'I-130'],
    summary: 'USCIS guidance on eligibility for family-based immigrant petitions, including the relationship and the petitioner\'s status.',
    ...policyManual('volume-6-part-b-chapter-2') },
  { title: 'USCIS Policy Manual: Petition to remove conditions on residence', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'I-751'],
    summary: 'USCIS guidance on Form I-751: the filing window, joint petitions and waivers, evidence and interviews.',
    ...policyManual('volume-6-part-i-chapter-3') },
  { title: 'USCIS Policy Manual: Continuous residence for naturalization', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'N-400'],
    summary: 'USCIS guidance on the continuous residence requirement and how absences are evaluated.',
    ...policyManual('volume-12-part-d-chapter-3') },
  { title: 'USCIS Policy Manual: Physical presence for naturalization', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'N-400'],
    summary: 'USCIS guidance on counting physical presence for naturalization.',
    ...policyManual('volume-12-part-d-chapter-4') },
  { title: 'USCIS Policy Manual: Good moral character, adjudicative factors', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'N-400', 'good moral character'],
    summary: 'USCIS guidance on how good moral character is assessed, including the statutory period and discretion.',
    ...policyManual('volume-12-part-f-chapter-2') },
  { title: 'USCIS Policy Manual: Marriage and marital union for naturalization', kind: 'guidance', practice: 'Immigration', tags: ['official', 'USCIS Policy Manual', 'N-400', 'marriage'],
    summary: 'USCIS guidance on the three-year naturalization route for spouses of U.S. citizens, including living in marital union.',
    ...policyManual('volume-12-part-g-chapter-2') },
  { title: 'Matter of Laureano, 19 I&N Dec. 1 (BIA 1983)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'BIA', 'marriage', 'bona fide marriage'],
    summary: 'Board precedent on sham marriages: the question is whether the parties intended to establish a life together at the time they married, shown by evidence such as joint property, commingled finances and shared residence.',
    ...pdf('https://www.justice.gov/sites/default/files/eoir/legacy/2012/08/14/2951.pdf', 'Matter-of-Laureano-19-IN-Dec-1.pdf') },
  { title: 'Matter of Mogharrabi, 19 I&N Dec. 439 (BIA 1987)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'BIA', 'asylum', 'well-founded fear'],
    summary: 'Board precedent applying Cardoza-Fonseca: a well-founded fear exists if a reasonable person in the applicant\'s circumstances would fear persecution on account of a protected ground.',
    ...pdf('https://www.justice.gov/sites/default/files/eoir/legacy/2012/08/14/3028.pdf', 'Matter-of-Mogharrabi-19-IN-Dec-439.pdf') },
  { title: 'Matter of Lozada, 19 I&N Dec. 637 (BIA 1988)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'BIA', 'motions', 'ineffective assistance'],
    summary: 'Board precedent setting the requirements for a motion based on ineffective assistance of counsel: affidavit, notice to prior counsel and a statement about a disciplinary complaint.',
    ...pdf('https://www.justice.gov/sites/default/files/eoir/legacy/2012/08/14/3059.pdf', 'Matter-of-Lozada-19-IN-Dec-637.pdf') },
  { title: 'Matter of Monreal-Aguinaga, 23 I&N Dec. 56 (BIA 2001)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'BIA', 'cancellation of removal', 'hardship'],
    summary: 'Board precedent defining exceptional and extremely unusual hardship for non-LPR cancellation: hardship substantially beyond what would ordinarily be expected from a family member\'s removal.',
    ...pdf('https://www.justice.gov/sites/default/files/eoir/legacy/2014/07/25/3447.pdf', 'Matter-of-Monreal-23-IN-Dec-56.pdf') },
  { title: 'Matter of Recinas, 23 I&N Dec. 467 (BIA 2002)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'BIA', 'cancellation of removal', 'hardship'],
    summary: 'Board precedent granting non-LPR cancellation on cumulative hardship factors to a single mother of U.S. citizen children, applying Monreal.',
    ...pdf('https://www.justice.gov/sites/default/files/eoir/legacy/2014/07/25/3479.pdf', 'Matter-of-Recinas-23-IN-Dec-467.pdf') },
  { title: 'Pereira v. Sessions, 585 U.S. 198 (2018)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'Supreme Court', 'stop-time rule', 'cancellation of removal'],
    summary: 'A notice to appear that does not state the time and place of the hearing does not trigger the stop-time rule for cancellation of removal. Slip opinion from supremecourt.gov.',
    ...pdf('https://www.supremecourt.gov/opinions/17pdf/17-459_1o13.pdf', 'Pereira-v-Sessions-17-459.pdf') },
  { title: 'Niz-Chavez v. Garland, 593 U.S. 155 (2021)', kind: 'precedent', practice: 'Immigration', tags: ['precedent', 'Supreme Court', 'stop-time rule', 'cancellation of removal'],
    summary: 'The notice to appear that triggers the stop-time rule must be a single document containing all the required information; a later hearing notice cannot complete it. Slip opinion from supremecourt.gov.',
    ...pdf('https://www.supremecourt.gov/opinions/20pdf/19-863_6jgm.pdf', 'Niz-Chavez-v-Garland-19-863.pdf') },
  { title: 'Form I-130, Petition for Alien Relative', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'I-130'],
    summary: 'Current USCIS edition of Form I-130. Check the edition date on uscis.gov before filing.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/i-130.pdf', 'i-130.pdf', 60_000) },
  { title: 'Form I-751, Petition to Remove Conditions on Residence', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'I-751'],
    summary: 'Current USCIS edition of Form I-751. Check the edition date on uscis.gov before filing.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/i-751.pdf', 'i-751.pdf', 60_000) },
  { title: 'Form N-400, Application for Naturalization', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'N-400'],
    summary: 'Current USCIS edition of Form N-400. Check the edition date on uscis.gov before filing.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/n-400.pdf', 'n-400.pdf', 60_000) },
  { title: 'Form I-589, Application for Asylum and for Withholding of Removal', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'I-589', 'asylum'],
    summary: 'Current edition of Form I-589, used before USCIS and the immigration court. Check the edition date on uscis.gov before filing.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/i-589.pdf', 'i-589.pdf', 60_000) },
  { title: 'Form I-864, Affidavit of Support Under Section 213A of the INA', kind: 'form', practice: 'Immigration', tags: ['official', 'USCIS form', 'I-864'],
    summary: 'Current USCIS edition of Form I-864. Check the edition date and the poverty guidelines (Form I-864P) on uscis.gov before filing.',
    ...pdf('https://www.uscis.gov/sites/default/files/document/forms/i-864.pdf', 'i-864.pdf', 60_000) },

  // Personal injury.
  { title: '28 CFR part 14: Administrative claims under the Federal Tort Claims Act', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'FTCA', 'SF-95'],
    summary: 'DOJ rules for presenting FTCA claims: when a claim is presented, who may file, evidence to submit, final denial and the six-month suit period. Official eCFR text.',
    ...ecfr(28, 14, '') },
  { title: '42 CFR 411.24: Medicare recovery of conditional payments', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'Medicare', 'liens'],
    summary: 'Medicare\'s right to recover conditional payments from a settlement or judgment, the 60-day repayment rule and recovery from any party that received payment. Official eCFR text.',
    ...ecfr(42, 411, '411.24') },
  { title: '42 CFR 411.37: Medicare recovery amount (procurement costs)', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'Medicare', 'liens'],
    summary: 'How Medicare reduces its recovery to account for the cost of procuring a judgment or settlement. Official eCFR text.',
    ...ecfr(42, 411, '411.37') },
  { title: '45 CFR 164.508: HIPAA authorizations', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'HIPAA', 'medical records'],
    summary: 'When a signed authorization is required and the core elements and required statements a valid authorization must contain. Official eCFR text.',
    ...ecfr(45, 164, '164.508') },
  { title: '49 CFR 395.8: Driver records of duty status (hours of service)', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'FMCSA', 'trucking', 'ELD'],
    summary: 'Records of duty status, supporting documents and the six-month carrier retention period. Official eCFR text.',
    ...ecfr(49, 395, '395.8') },
  { title: '49 CFR 391.51: Driver qualification files', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'FMCSA', 'trucking'],
    summary: 'Contents of a motor carrier\'s driver qualification file and how long it is kept. Official eCFR text.',
    ...ecfr(49, 391, '391.51') },
  { title: '49 CFR 382.303: Post-accident drug and alcohol testing', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'FMCSA', 'trucking', 'testing'],
    summary: 'When a carrier must test a driver after a crash, the 2, 8 and 32 hour limits, and records required when a test is not done. Official eCFR text.',
    ...ecfr(49, 382, '382.303') },
  { title: '49 CFR 396.3: Inspection, repair and maintenance records', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'FMCSA', 'trucking', 'maintenance'],
    summary: 'Carrier duties to inspect, repair and maintain vehicles, and the record retention period. Official eCFR text.',
    ...ecfr(49, 396, '396.3') },
  { title: '49 CFR 390.15: Accident register and assistance with investigations', kind: 'guidance', practice: 'Personal injury', tags: ['official', 'eCFR', 'FMCSA', 'trucking'],
    summary: 'The carrier accident register, its contents and the three-year retention period. Official eCFR text.',
    ...ecfr(49, 390, '390.15') },
  { title: 'Daubert v. Merrell Dow Pharmaceuticals, Inc., 509 U.S. 579 (1993)', kind: 'precedent', practice: 'Personal injury', tags: ['precedent', 'Supreme Court', 'experts', 'evidence'],
    summary: 'The trial judge must ensure expert scientific testimony is relevant and reliable under Federal Rule of Evidence 702. From the official U.S. Reports (Library of Congress).',
    ...pdf('https://tile.loc.gov/storage-services/service/ll/usrep/usrep509/usrep509579/usrep509579.pdf', 'Daubert-509-US-579.pdf') },
  { title: 'State Farm Mut. Auto. Ins. Co. v. Campbell, 538 U.S. 408 (2003)', kind: 'precedent', practice: 'Personal injury', tags: ['precedent', 'Supreme Court', 'punitive damages'],
    summary: 'Due process limits on punitive damages: the reprehensibility, ratio and comparable penalty guideposts, with few awards exceeding a single-digit ratio. From the official U.S. Reports (Library of Congress).',
    ...pdf('https://tile.loc.gov/storage-services/service/ll/usrep/usrep538/usrep538408/usrep538408.pdf', 'State-Farm-v-Campbell-538-US-408.pdf') },
  { title: 'Arkansas Dept. of Health and Human Services v. Ahlborn, 547 U.S. 268 (2006)', kind: 'precedent', practice: 'Personal injury', tags: ['precedent', 'Supreme Court', 'Medicaid', 'liens'],
    summary: 'A state Medicaid agency\'s recovery from a tort settlement is limited to the portion representing payment for medical care. From the official U.S. Reports (Library of Congress).',
    ...pdf('https://tile.loc.gov/storage-services/service/ll/usrep/usrep547/usrep547268/usrep547268.pdf', 'Ahlborn-547-US-268.pdf') },
  { title: 'Gallardo v. Marstiller, 596 U.S. 420 (2022)', kind: 'precedent', practice: 'Personal injury', tags: ['precedent', 'Supreme Court', 'Medicaid', 'liens'],
    summary: 'A state Medicaid agency may seek reimbursement from the portion of a settlement for past and future medical expenses, not only past expenses. Slip opinion from supremecourt.gov.',
    ...pdf('https://www.supremecourt.gov/opinions/21pdf/20-1263_g2bh.pdf', 'Gallardo-v-Marstiller-20-1263.pdf') },
  { title: 'Standard Form 95, Claim for Damage, Injury, or Death', kind: 'form', practice: 'Personal injury', tags: ['official', 'federal form', 'FTCA', 'SF-95'],
    summary: 'The standard form for presenting an FTCA administrative claim. Check the agency\'s own instructions and the current edition on gsa.gov before filing.',
    ...pdf('https://www.gsa.gov/system/files/SF95-07a.pdf', 'SF95.pdf', 60_000) },
];

// House style: no em dashes anywhere a lawyer reads. Official texts keep their words;
// only the dash punctuation is normalised (the original file is stored unchanged).
function undash(s: string): string {
  return s.replace(/\s*\u2014\s*(?=\()/g, ': ').replace(/\s+\u2014\s+/g, ', ').replace(/(\w)\u2014(\w)/g, '$1, $2').replace(/\u2014/g, '-');
}

function parsePositions(md: string) {
  const out: { topic: string; preferred: string; fallback: string; escalate: string; severity: 'high' | 'medium' | 'low' }[] = [];
  for (const sec of md.split(/^## /m).slice(1)) {
    const heading = sec.slice(0, sec.indexOf('\n')).trim();
    const m = heading.match(/^\d+\.\s+(.*)$/);
    if (!m) continue;
    const row = (k: string) => (sec.match(new RegExp(`\\|\\s*\\*\\*${k}\\*\\*\\s*\\|\\s*(.*?)\\s*\\|\\s*$`, 'm'))?.[1] || '').trim();
    const sev = row('Severity');
    out.push({ topic: m[1], preferred: row('Preferred'), fallback: row('Fallback'), escalate: row('Escalate if'), severity: /^High:/i.test(sev) ? 'high' : /^Medium:/i.test(sev) ? 'medium' : 'low' });
  }
  return out;
}

const pb = await db();
const firm = await pb.collection('firms').getFirstListItem<any>(pb.filter('slug = {:s}', { s: slug }));
const partner = (await pb.collection('users').getList<any>(1, 1, { filter: pb.filter('firm = {:f} && role = "partner"', { f: firm.id }), sort: 'created' })).items[0];
const counts = { playbooks: 0, clauses: 0, templates: 0, official: 0, failed: [] as string[] };

for (const p of PLAYBOOKS) {
  const data = { firm: firm.id, name: p.name, practice: p.practice, description: p.description, content: p.md, positions: parsePositions(p.md), owner: p.owner, effective_date: new Date().toISOString() };
  const ex = await pb.collection('playbooks').getList(1, 1, { filter: pb.filter('firm = {:f} && name = {:n}', { f: firm.id, n: p.name }) });
  if (ex.items[0]) await pb.collection('playbooks').update(ex.items[0].id, data); else await pb.collection('playbooks').create(data);
  counts.playbooks++;
}

for (const c of CLAUSES) {
  const data = { firm: firm.id, key: c.key, title: c.title, category: c.category, jurisdiction: c.jurisdiction, position: c.position, body: c.body, guidance: c.guidance, variants: c.variants || [], tags: c.tags, source: c.source, approved: true };
  const ex = await pb.collection('clauses').getList(1, 1, { filter: pb.filter('firm = {:f} && key = {:k}', { f: firm.id, k: c.key }) });
  if (ex.items[0]) await pb.collection('clauses').update(ex.items[0].id, data); else await pb.collection('clauses').create({ ...data, usage_count: 0 });
  counts.clauses++;
}

async function upsertDoc(d: { title: string; kind: string; practice: string; summary: string; tags: string[]; text: string; file: Blob; filename: string }) {
  const form = new FormData();
  const fields: Record<string, string> = { firm: firm.id, title: d.title, kind: d.kind, practice: d.practice, filename: d.filename, text: d.text, chars: String(d.text.length), summary: d.summary, tags: JSON.stringify(d.tags), approved: 'true' };
  if (partner) fields.uploaded_by = partner.id;
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', d.file, d.filename);
  const ex = await pb.collection('library_documents').getList(1, 1, { filter: pb.filter('firm = {:f} && title = {:t}', { f: firm.id, t: d.title }) });
  if (ex.items[0]) await pb.collection('library_documents').update(ex.items[0].id, form); else await pb.collection('library_documents').create(form);
}

for (const t of TEMPLATES) {
  await upsertDoc({ ...t, file: new Blob([t.text], { type: 'text/plain' }), filename: `${t.key}.txt` });
  counts.templates++;
}

if (!noFetch) {
  for (const o of OFFICIAL) {
    try {
      const got = await o.get();
      got.text = undash(got.text);
      if (got.text.length < 500) throw new Error('too little text');
      await upsertDoc({ title: o.title, kind: o.kind, practice: o.practice, summary: `${o.summary} Source: ${o.url} (retrieved ${today}).`, tags: o.tags, ...got });
      counts.official++;
    } catch (e: any) { counts.failed.push(`${o.title}: ${e.message}`); }
  }
}

await audit({ firm: firm.id, type: 'library.document.added', actorType: 'system', summary: `Library seeded with US practice knowledge: ${counts.playbooks} playbooks, ${counts.clauses} clauses, ${counts.templates} templates and checklists, ${counts.official} official sources`, resourceType: 'firm', resourceId: firm.id });
console.log(JSON.stringify(counts, null, 1));
process.exit(0);
