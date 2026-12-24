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

  it('keeps the vendor where the vendor is meant', () => {
    const inputs = [
      'Ask CouncilGPT to raise it.',
      'Prepared by Lisa (CouncilGPT) for review',
      "Lisa's answer, in the Lisa tab",
      '[CouncilGPT note] done',
      '<LisaMark /> ask_lisa lisa_state CouncilGPTMark',
      'Welcome to CouncilGPT',
      'CouncilGPT-CauseList/1.0',
    ];
    const expected = [
      'Ask CouncilGPT to raise it.',
      'Prepared by Nyaya Setu for review',
      "Nyaya Setu's answer, in the Nyaya Setu tab",
      '[Nyaya Setu note] done',
      '<LisaMark /> ask_lisa lisa_state CouncilGPTMark',
      'Welcome to Nyaya Setu',
      'CouncilGPT-CauseList/1.0',
    ];
    const moduleUrl = JSON.stringify(new URL('../scripts/nyayasetu-rename.mjs', import.meta.url).href);
    const source = `import { rename } from ${moduleUrl}; console.log(JSON.stringify(${JSON.stringify(inputs)}.map(rename)));`;
    const actual = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8' }));
    expect(actual).toEqual(expected);
  });
});
