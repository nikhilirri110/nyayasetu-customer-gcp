import { beforeEach, describe, expect, it, vi } from 'vitest';

const scheduleCallback = vi.fn(async () => ({ status: 'ok', message: 'Calling back now.' }));
const recordLateAnswer = vi.fn(async () => ({}));
vi.mock('@/lib/os/phone/server', () => ({ scheduleCallback }));
vi.mock('@/lib/os/conversations', () => ({ recordLateAnswer }));

const { askFinished, askStarted, callWanted, resetCallWhenReady, wantCall } = await import('@/lib/os/voice-call-when-ready');
const user = { id: 'u1', firm: 'f1' } as any;

describe('call me when it is ready (voice panel)', () => {
  beforeEach(() => { resetCallWhenReady(); scheduleCallback.mockClear(); recordLateAnswer.mockClear(); });

  it('needs an answer still running', () => {
    expect(wantCall('u1')).toBe(false);
    askStarted('u1');
    expect(wantCall('u1')).toBe(true);
  });

  it('phones the lawyer with the answer once it lands, then forgets the request', async () => {
    askStarted('u1');
    wantCall('u1');
    expect(await askFinished(user, 'Draft the citation summary', 'Here it is.', true)).toBe(true);
    expect(scheduleCallback).toHaveBeenCalledWith(user, 0, 'the answer to: Draft the citation summary', 'Here it is.');
    expect(recordLateAnswer).toHaveBeenCalledOnce();
    expect(callWanted('u1')).toBe(false);
  });

  it('does not call without the request, or for a failed answer', async () => {
    askStarted('u1');
    expect(await askFinished(user, 'q', 'a', true)).toBe(false);
    askStarted('u1');
    wantCall('u1');
    expect(await askFinished(user, 'q', '', false)).toBe(false);
    expect(scheduleCallback).not.toHaveBeenCalled();
  });

  it('covers every answer still running when they asked', async () => {
    askStarted('u1');
    askStarted('u1');
    wantCall('u1');
    expect(await askFinished(user, 'q1', 'a1', true)).toBe(true);
    expect(callWanted('u1')).toBe(true);
    expect(await askFinished(user, 'q2', 'a2', true)).toBe(true);
    expect(callWanted('u1')).toBe(false);
  });

  it('tells the voice model which tool to use for "call me when it is done"', async () => {
    const { voiceInstruction, SERVER_TOOLS } = await import('@/lib/os/voice-tools');
    expect(SERVER_TOOLS).toContain('call_when_ready');
    expect(voiceInstruction({ name: 'M', role: 'partner', firm: 'F', today: '2026-10-13', page: 'Today', language: 'en-US' })).toMatch(/call_when_ready, not schedule_call: never ask them for a time/);
  });
});
