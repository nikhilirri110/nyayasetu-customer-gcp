// LiveProvider: the replaceable realtime voice model behind the Nyaya Setu pet.
// Gemini Live on Vertex is the first implementation; Nova Sonic on Bedrock can
// implement the same interface later without touching the gateway or the UI.

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export interface LiveSetup {
  systemInstruction: string;
  tools: FunctionDeclaration[];
  voice: string;
  /** BCP-47 code to pin, or undefined to let the model detect the language. */
  languageCode?: string;
  /** Transcription hints, e.g. ["en-US", "te-IN"]. */
  languageHints: string[];
  /** Sliding window: when the context passes triggerTokens, trim to targetTokens. */
  triggerTokens: number;
  targetTokens: number;
  /** Short text recap seeded into a fresh session after a reconnect. */
  recap?: { role: 'user' | 'model'; text: string }[];
}

export interface Usage {
  promptTokens: number;
  responseTokens: number;
  totalTokens: number;
}

export type LiveEvent =
  | { type: 'ready' }
  | { type: 'audio'; pcm24k: Buffer }
  | { type: 'input_transcript'; text: string }
  | { type: 'output_transcript'; text: string }
  | { type: 'interrupted' }
  | { type: 'turn_complete' }
  | { type: 'tool_call'; calls: { id: string; name: string; args: Record<string, unknown> }[] }
  | { type: 'tool_cancel'; ids: string[] }
  | { type: 'go_away'; timeLeftMs: number }
  | { type: 'usage'; usage: Usage }
  | { type: 'closed'; code: number; reason: string }
  | { type: 'error'; message: string };

export interface LiveProvider {
  readonly name: string;
  connect(setup: LiveSetup, onEvent: (e: LiveEvent) => void): Promise<void>;
  sendAudio(pcm16k: Buffer): void;
  /** One JPEG frame (camera or screen), at most about one per second. */
  sendImage(jpeg: Buffer): void;
  /** A text turn from the lawyer or a system note (e.g. "3 files uploaded"). */
  sendText(text: string): void;
  /** Silent context (what is on screen): remembered, never answered on its own. */
  sendContext(text: string): void;
  sendToolResults(results: { id: string; name: string; response: Record<string, unknown> }[]): void;
  close(): void;
}
