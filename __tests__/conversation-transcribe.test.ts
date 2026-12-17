import { describe, expect, it } from 'vitest';
import { diarizePrompt, parseDiarized, romanisedLanguage, scriptLanguage, speakerLabel } from '@/lib/os/transcribe';
import { mergeSegments, pieceOffset } from '@/lib/os/conversation-server';

// Listening mode: speaker turns from the transcription models, in Telugu,
// Hindi, English and code-mixed speech, placed on the conversation's clock.

describe('parseDiarized', () => {
  it('reads the Gemini JSON reply and shifts it to where the piece starts', () => {
    const gemini = JSON.stringify({ segments: [
      { speaker: 'A', start: 0.4, end: 3.2, text: 'Sir, naa case gurinchi vachanu.', lang: 'mixed' },
      { speaker: 'B', start: 3.5, end: 6, text: 'నోటీసు ఎప్పుడు వచ్చింది?', lang: 'te' },
      { speaker: 'A', start: 6.1, end: 9, text: '   ', lang: 'te' },
    ] });
    expect(parseDiarized(gemini, 30)).toEqual([
      { speaker: 'A', start: 30.4, end: 33.2, text: 'Sir, naa case gurinchi vachanu.', lang: 'mixed' },
      { speaker: 'B', start: 33.5, end: 36, text: 'నోటీసు ఎప్పుడు వచ్చింది?', lang: 'te' },
    ]);
  });

  it('reads OpenAI diarized_json and fenced JSON, fills a missing time and the language from the script', () => {
    const openai = { text: 'x', segments: [
      { type: 'transcript.text.segment', id: 'seg_0', speaker: 'speaker_0', start: 0, end: 2.5, text: 'मेरा केस कब लगेगा?' },
      { type: 'transcript.text.segment', id: 'seg_1', speaker: 'speaker_1', text: 'When did you get the notice?' },
    ] };
    expect(parseDiarized(openai)).toEqual([
      { speaker: 'A', start: 0, end: 2.5, text: 'मेरा केस कब लगेगा?', lang: 'hi' },
      { speaker: 'B', start: 2.5, end: 2.5, text: 'When did you get the notice?', lang: 'en' },
    ]);
    expect(parseDiarized('```json\n[{"speaker":"Speaker B","start":"1:05","end":"1:07.5","text":"Repu teesukurandi","lang":"te-IN"}]\n```')).toEqual([
      { speaker: 'B', start: 65, end: 67.5, text: 'Repu teesukurandi', lang: 'te' },
    ]);
  });

  it('keeps plain text that is not JSON as one turn, and nothing for an empty reply', () => {
    expect(parseDiarized('Hello sir', 15)).toEqual([{ speaker: 'A', start: 15, end: 15, text: 'Hello sir', lang: 'en' }]);
    expect(parseDiarized('')).toEqual([]);
    expect(parseDiarized({ segments: [] })).toEqual([]);
  });

  it('labels speakers with one letter each', () => {
    expect(['Speaker A', 'b', 'speaker_0', 'SPEAKER 2', 3, ''].map(speakerLabel)).toEqual(['A', 'B', 'A', 'C', 'D', 'A']);
  });

  it('tells the language from the script, code-mixed when English words are mixed in', () => {
    expect(scriptLanguage('నా భూమి వాళ్ళు తీసుకున్నారు')).toBe('te');
    expect(scriptLanguage('मुझे नोटिस मिला')).toBe('hi');
    expect(scriptLanguage('When did you receive it?')).toBe('en');
    expect(scriptLanguage('Sir, notice వచ్చింది last week, Revenue office నుంచి')).toBe('mixed');
  });

  it('romanised Hindi and Telugu (an OpenAI transcript labels them English) are tagged hi and te', () => {
    expect(romanisedLanguage('Mera case hai, Tahsildar ne order diya, mujhe notice nahi mila')).toBe('hi');
    expect(romanisedLanguage('Naa bhoomi patta ledu, notice kuda raaledu, em cheyali garu')).toBe('te');
    const segs = parseDiarized({ segments: [
      { speaker: 'A', start: 0, end: 3, text: 'Mera case hai, mujhe notice nahi mila sahab' },
      { speaker: 'B', start: 3, end: 6, text: 'When did you get the notice?' },
      { speaker: 'C', start: 6, end: 9, text: 'పట్టా మా నాన్న పేరు మీద ఉంది', lang: 'en' },
    ] });
    expect(segs.map((x) => x.lang)).toEqual(['hi', 'en', 'te']);
  });
});

describe('diarizePrompt', () => {
  it('asks for every script as spoken, never translated, and carries the last turns so a voice keeps its letter', () => {
    const p = diarizePrompt(['Ravi Kumar', 'Asha Rao'], [{ speaker: 'B', text: 'Bring the order copy.' }]);
    expect(p).toMatch(/Telugu script/);
    expect(p).toMatch(/Never translate/);
    expect(p).toMatch(/Ravi Kumar, Asha Rao/);
    expect(p).toMatch(/B: Bring the order copy\.[\s\S]*Keep the same letter/);
    expect(p).not.toMatch(/\u2014/);
    expect(diarizePrompt([])).not.toMatch(/continues a conversation/);
  });
});

describe('pieces on one clock', () => {
  it('a piece starts after every earlier one (a missing piece counts as 15 s)', () => {
    const audio = [{ seq: 0, file: 'a', seconds: 14.5 }, { seq: 2, file: 'c', seconds: 15 }];
    expect(pieceOffset(audio, 0)).toBe(0);
    expect(pieceOffset(audio, 1)).toBe(14.5);
    expect(pieceOffset(audio, 3)).toBe(44.5);
  });

  it('merges turns in time order, numbered from 0, roles kept', () => {
    const merged = mergeSegments(
      [{ i: 0, speaker: 'A', role: 'client', start: 20, end: 25, text: 'later', lang: 'en' }],
      [{ speaker: 'B', start: 2, end: 4, text: 'first', lang: 'te' }],
    );
    expect(merged).toEqual([
      { i: 0, speaker: 'B', role: '', start: 2, end: 4, text: 'first', lang: 'te' },
      { i: 1, speaker: 'A', role: 'client', start: 20, end: 25, text: 'later', lang: 'en' },
    ]);
  });
});
