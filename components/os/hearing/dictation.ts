'use client';
// Dictation for the hearing update: Telugu, Hindi or English spoken, saved as
// text (the existing transcription endpoint) and the recording kept so it can
// be stored with the note.
import * as React from 'react';
import { toast } from 'sonner';
import { pb } from '@/lib/os/pb';

export function useDictation(onText: (t: string) => void) {
  const [state, setState] = React.useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [recordings, setRecordings] = React.useState<Blob[]>([]);
  const rec = React.useRef<MediaRecorder | null>(null);
  const chunks = React.useRef<Blob[]>([]);
  const textRef = React.useRef(onText);
  textRef.current = onText;
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: r.mimeType || 'audio/webm' });
        setRecordings((x) => [...x, blob]);
        setState('transcribing');
        try {
          const fd = new FormData();
          fd.append('audio', blob, 'hearing-update.webm');
          const res = await fetch('/api/os/intake/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${pb().authStore.token}` }, body: fd });
          const j = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(j?.error || 'Transcription failed');
          textRef.current(String(j.text || ''));
        } catch (e: any) { toast.error(e?.message || 'Transcription failed', { description: 'The recording is kept with the note.' }); } finally { setState('idle'); }
      };
      r.start();
      rec.current = r;
      setState('recording');
    } catch { toast.error('Microphone not available'); }
  };
  const stop = () => rec.current?.stop();
  return { state, start, stop, recordings, clear: () => setRecordings([]) };
}
