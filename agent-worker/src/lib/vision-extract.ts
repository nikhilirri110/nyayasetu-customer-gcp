/**
 * Vision/OCR transcription for vault files that have no machine-readable text.
 *
 * Scanned and photocopied PDFs (and image uploads) carry no text layer, so
 * unpdf/mammoth extract nothing. Claude reads PDFs and images natively with
 * vision — it sees the rendered pages and transcribes them — so we send the
 * actual file bytes to the Messages API as a `document` (PDF) or `image` block
 * and ask for a verbatim transcription. Native PDF support needs no beta header;
 * the request cap is 32MB / up to 600 pages on a 1M-context model.
 *
 * Provider-aware: the worker may talk to Claude via Vertex AI (default) or the
 * native Anthropic API — both support native PDF + vision and the same model
 * aliases, so we build whichever client matches config.llmProvider.
 */
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import { config } from '../config.js';

export type VisionStatus = 'success' | 'unsupported' | 'too_large' | 'error';
export interface VisionResult {
  text: string;
  status: VisionStatus;
  error?: string;
}

const IMAGE_MIME: Record<string, 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

const TRANSCRIBE_PROMPT =
  'You are a precise OCR transcription engine. Transcribe ALL text from the attached ' +
  'file exactly as it appears, in natural reading order. Preserve headings, paragraphs, ' +
  'lists, and tables (render tables as simple markdown). Include text from stamps, ' +
  'handwriting, signatures, headers, and footers wherever legible. Do NOT summarize, ' +
  'paraphrase, interpret, translate, or add any commentary. If a passage is illegible, ' +
  'write [illegible]. Output only the transcription.';

/** PDF (document block) or image (image block) — anything else can't be OCR'd here. */
function classify(fileName: string, fileType: string): { kind: 'pdf' } | { kind: 'image'; mime: string } | null {
  const name = fileName.toLowerCase();
  const type = (fileType || '').toLowerCase();
  if (name.endsWith('.pdf') || type.includes('pdf')) return { kind: 'pdf' };
  const ext = name.split('.').pop() ?? '';
  if (IMAGE_MIME[ext]) return { kind: 'image', mime: IMAGE_MIME[ext] };
  if (type.startsWith('image/')) {
    const sub = type.slice('image/'.length).split(';')[0];
    if (sub === 'jpeg' || sub === 'png' || sub === 'gif' || sub === 'webp') {
      return { kind: 'image', mime: `image/${sub}` };
    }
  }
  return null;
}

let cachedClient: Anthropic | AnthropicVertex | null = null;
function getClient(): Anthropic | AnthropicVertex {
  if (cachedClient) return cachedClient;
  if (config.llmProvider === 'vertex') {
    // Auths via ADC (the Cloud Run service account); bare first-party model IDs.
    cachedClient = new AnthropicVertex({ projectId: config.vertexProjectId, region: config.vertexRegion });
  } else {
    // 'anthropic' uses the API key; 'subscription' falls back to ambient creds.
    cachedClient = new Anthropic(config.anthropicApiKey ? { apiKey: config.anthropicApiKey } : {});
  }
  return cachedClient;
}

/**
 * Transcribe a file's text with Claude vision. Never throws — failures and
 * unsupported/oversized files come back as a status so the caller can fall back.
 */
export async function visionTranscribe(
  buffer: ArrayBuffer,
  fileName: string,
  fileType: string,
  maxChars: number,
): Promise<VisionResult> {
  if (!config.vaultOcr) return { text: '', status: 'unsupported', error: 'vault OCR is disabled' };

  const kind = classify(fileName, fileType);
  if (!kind) return { text: '', status: 'unsupported', error: `not an OCR-able type: ${fileType || fileName}` };

  // A 0-byte buffer here usually means the bytes were consumed/detached upstream
  // (e.g. a PDF parser that transferred the ArrayBuffer). Fail clearly instead of
  // sending an empty document to the API.
  if (!buffer || buffer.byteLength === 0) {
    return { text: '', status: 'error', error: 'file bytes unavailable (empty or detached buffer)' };
  }

  if (buffer.byteLength > config.vaultOcrMaxBytes) {
    return {
      text: '',
      status: 'too_large',
      error: `file is ${Math.round(buffer.byteLength / 1024 / 1024)}MB, over the ${Math.round(
        config.vaultOcrMaxBytes / 1024 / 1024,
      )}MB OCR limit`,
    };
  }

  try {
    // Encode inside the try so a detached/invalid buffer surfaces as a caught
    // status, never an uncaught throw that crashes the worker. (unpdf can detach
    // a shared ArrayBuffer; extract-document-text copies to avoid that, but stay
    // defensive here too.)
    const data = Buffer.from(buffer).toString('base64'); // no newlines — required by the API
    const fileBlock =
      kind.kind === 'pdf'
        ? { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data } }
        : { type: 'image' as const, source: { type: 'base64' as const, media_type: kind.mime as any, data } };

    if (config.llmProvider === 'vertex') {
      // Validate ADC up front: the Vertex SDK resolves credentials on a side
      // promise that can escape the awaited request and surface as an unhandled
      // rejection (crashing the worker) when ADC is missing. Resolving it here
      // means any credential problem is caught by this try/catch instead.
      const { GoogleAuth } = await import('google-auth-library');
      await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] }).getClient();
    }
    const client = getClient();
    // MUST stream: at max_tokens=32000 the SDK REJECTS a non-streaming request
    // ("Streaming is required for operations that may take longer than 10 minutes")
    // — which silently broke OCR on exactly the large photocopied PDFs lawyers
    // upload. Streaming removes that ceiling. The earlier unhandled-rejection worry
    // (a Vertex credential error escaping on a side promise) is already handled by
    // the ADC pre-flight above; here we additionally attach a no-op 'error' listener
    // so a stray stream 'error' event can never crash the process, and await
    // finalMessage() inside this try/catch so any real error becomes a status.
    // Thinking is omitted (transcription needs none); no sampling params.
    const stream = client.messages.stream({
      model: config.vaultOcrModel,
      max_tokens: 32000,
      messages: [{ role: 'user', content: [fileBlock, { type: 'text', text: TRANSCRIBE_PROMPT }] }],
    });
    stream.on('error', () => {}); // swallow at the emitter; finalMessage() still rejects
    const msg = await stream.finalMessage();
    const text = msg.content
      .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    if (!text) return { text: '', status: 'error', error: 'vision returned no text' };
    return { text: text.slice(0, maxChars), status: 'success' };
  } catch (err) {
    return { text: '', status: 'error', error: (err as Error).message };
  }
}
