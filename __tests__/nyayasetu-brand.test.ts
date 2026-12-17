// Nyaya Setu (v5-India): no user-facing "Lisa" is left, and the product name
// lawyers see is Nyaya Setu. The codemod's --check mode lists what remains.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('Nyaya Setu rename', () => {
  it('never shows "OS" after the name', () => {
    let out = '';
    try {
      out = execFileSync('grep', ['-rnE', ">\\s*OS\\s*<|'OS'|\"OS\"|Setu OS|CouncilGPT OS", 'app', 'components'], { encoding: 'utf8' }).trim();
    } catch (e: any) {
      if (e.status !== 1) throw e; // 1: grep found nothing
    }
    expect(out.split('\n').filter((l) => l && !/^\S+:\d+:\s*\/\//.test(l))).toEqual([]);
  });

  it('leaves no user-facing Lisa or CouncilGPT product name behind', () => {
    let out = '';
    let code = 0;
    try {
      out = execFileSync('node', ['scripts/nyayasetu-rename.mjs', '--check'], { encoding: 'utf8' });
    } catch (e: any) {
      code = e.status ?? 1;
      out = String(e.stdout || '') + String(e.stderr || '');
    }
    expect(out.trim().split('\n').filter((l) => l && !l.startsWith('ok')).slice(0, 20)).toEqual([]);
    expect(code).toBe(0);
  });

  it('keeps the vendor where the vendor is meant', async () => {
    const { rename } = await import('../scripts/nyayasetu-rename.mjs');
    expect(rename('Ask CouncilGPT to raise it.')).toBe('Ask CouncilGPT to raise it.');
    expect(rename('Prepared by Lisa (CouncilGPT) for review')).toBe('Prepared by Nyaya Setu for review');
    expect(rename("Lisa's answer, in the Lisa tab")).toBe("Nyaya Setu's answer, in the Nyaya Setu tab");
    expect(rename('[CouncilGPT note] done')).toBe('[Nyaya Setu note] done');
    expect(rename('<LisaMark /> ask_lisa lisa_state CouncilGPTMark')).toBe('<LisaMark /> ask_lisa lisa_state CouncilGPTMark');
    expect(rename('Welcome to CouncilGPT')).toBe('Welcome to Nyaya Setu');
    expect(rename('CouncilGPT-CauseList/1.0')).toBe('CouncilGPT-CauseList/1.0');
  });
});
