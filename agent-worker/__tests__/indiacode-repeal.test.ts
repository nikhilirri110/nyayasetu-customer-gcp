/**
 * Repeal-awareness for the India Code cross-check.
 *
 * The three colonial-era codes (IPC / CrPC / Indian Evidence Act) were replaced
 * by the Bharatiya Nyaya Sanhita / Nagarik Suraksha Sanhita / Sakshya Adhiniyam
 * with effect from 1 July 2024. India Code still serves the old Acts' text, so a
 * plain section fetch succeeds and reads as "verified" — which is how a live run
 * ended up citing Indian Evidence Act ss. 67/73 with no mention that the Act had
 * been replaced. These tests pin the metadata and the wording of the note the
 * agent sees, since that note is the only thing standing between a successful
 * fetch and a confidently-stale citation.
 */
import { describe, it, expect } from 'vitest';
import { findIndiaCodeAct, actStatusNote, type ActRef } from '../src/tools/indiacode-tools.js';

const REPLACEMENTS: Array<[string, string]> = [
  ['Indian Penal Code, 1860', 'Bharatiya Nyaya Sanhita, 2023'],
  ['Code of Criminal Procedure, 1973', 'Bharatiya Nagarik Suraksha Sanhita, 2023'],
  ['Indian Evidence Act, 1872', 'Bharatiya Sakshya Adhiniyam, 2023'],
];

describe('repealed Act metadata', () => {
  it.each(REPLACEMENTS)('marks %s as repealed by %s', (oldName, newName) => {
    const act = findIndiaCodeAct(oldName);
    expect(act).toBeDefined();
    expect(act!.repealedBy).toBe(newName);
    expect(act!.supersededFrom).toBe('1 July 2024');
  });

  it.each(REPLACEMENTS)('resolves the short alias of %s to the repealed entry', (oldName) => {
    // The agent usually passes what Indian Kanoon printed, e.g. "IPC".
    const aliasByName: Record<string, string> = {
      'Indian Penal Code, 1860': 'IPC',
      'Code of Criminal Procedure, 1973': 'CrPC',
      'Indian Evidence Act, 1872': 'Evidence Act',
    };
    const act = findIndiaCodeAct(aliasByName[oldName]);
    expect(act?.repealedBy).toBeDefined();
  });

  it.each(REPLACEMENTS)('records the reverse link on the successor of %s', (oldName, newName) => {
    const successor = findIndiaCodeAct(newName);
    expect(successor).toBeDefined();
    expect(successor!.replaces).toBe(oldName);
    expect(successor!.repealedBy).toBeUndefined();
  });

  it('leaves Acts that are still in force unmarked', () => {
    for (const name of ['Motor Vehicles Act, 1988', 'Indian Contract Act, 1872', 'Consumer Protection Act, 2019']) {
      const act = findIndiaCodeAct(name);
      expect(act, name).toBeDefined();
      expect(act!.repealedBy, name).toBeUndefined();
      expect(act!.replaces, name).toBeUndefined();
    }
  });
});

describe('actStatusNote', () => {
  it('returns null for an Act that is neither repealed nor a successor', () => {
    expect(actStatusNote(findIndiaCodeAct('Motor Vehicles Act, 1988')!)).toBeNull();
  });

  it('warns that a repealed Act was replaced, and names the successor', () => {
    const note = actStatusNote(findIndiaCodeAct('Indian Evidence Act, 1872')!);
    expect(note).toContain('REPEALED');
    expect(note).toContain('Bharatiya Sakshya Adhiniyam, 2023');
    expect(note).toContain('1 July 2024');
  });

  it('tells the agent to cite the successor provision alongside the old one', () => {
    const note = actStatusNote(findIndiaCodeAct('Indian Penal Code, 1860')!)!;
    // Must push it to actually look the successor up rather than guess a mapping.
    expect(note).toContain('verify_indian_statute_section');
    expect(note).toContain('Bharatiya Nyaya Sanhita, 2023');
  });

  it('preserves the savings rule so pre-cutover matters are not mis-corrected', () => {
    const note = actStatusNote(findIndiaCodeAct('Code of Criminal Procedure, 1973')!)!;
    // Conduct/proceedings before the cutover are still governed by the old Act —
    // the agent must not "correct" a 2019 matter onto the BNSS.
    expect(note).toMatch(/before 1 July 2024/i);
    expect(note).toMatch(/still (applies|governs)/i);
  });

  it('notes on a successor Act that it only bites from the cutover date', () => {
    const note = actStatusNote(findIndiaCodeAct('Bharatiya Sakshya Adhiniyam, 2023')!)!;
    expect(note).toContain('1 July 2024');
    expect(note).toContain('Indian Evidence Act, 1872');
  });

  it('does not fabricate a section-number mapping between the codes', () => {
    // Section renumbering is not 1:1 (e.g. IPC 302 -> BNS 103). Encoding a guessed
    // map here would be worse than telling the agent to look it up.
    for (const [oldName] of REPLACEMENTS) {
      const note = actStatusNote(findIndiaCodeAct(oldName)!)!;
      expect(note).not.toMatch(/section \d+ (?:becomes|maps to|is now) section \d+/i);
    }
  });
});

describe('ActRef typing', () => {
  it('keeps the new fields optional so unmarked Acts stay valid', () => {
    const minimal: ActRef = { name: 'X', aliases: [], handle: 'h', actid: '1' };
    expect(minimal.repealedBy).toBeUndefined();
  });
});
