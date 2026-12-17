# Mobile Cases + Improve + Voice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add full case management, one-tap "Improve message", and live voice dictation to the LISA Flutter mobile app, with the supporting backend routes in the lisa Next.js app.

**Architecture:** The Flutter app (Riverpod + go_router + Cupertino) keeps PocketBase for auth only and talks REST to lisa with the PocketBase JWT as a Bearer token. Case edit/delete/members reuse the existing bearer-authenticated `/api/cases/*` web routes; Improve and Voice get new `/api/mobile/ai/*` routes that share extracted helpers with their web equivalents. Voice streams PCM16 mic audio over a WebSocket to OpenAI Realtime, exactly like the web client.

**Tech Stack:** Next.js app router + vitest (lisa); Flutter 3 / Dart 3.11, flutter_riverpod 3, go_router, `http`, new deps `record` + `web_socket_channel` (mobile).

**Spec:** `docs/superpowers/specs/2026-08-14-mobile-cases-improve-voice-design.md` (in the lisa repo).

## Global Constraints

- Two repos. **lisa** = `/Users/hemanthkumar/Documents/GitHub/councilgpt/lisa`, work on the current branch `predev`. **mobile** = `/Users/hemanthkumar/Documents/GitHub/councilgpt/mobile`, a separate git repo — before Task 6, create branch `feat/cases-improve-voice` from `main`.
- lisa verification gates: `npx tsc --noEmit` and `npx vitest run` (ESLint is configured empty in this repo and checks nothing — do not rely on it).
- mobile verification gates: `flutter analyze` and `flutter test` (run from the mobile repo root).
- Web request/response shapes must not change: `/api/ai/refine` keeps `{ lastResponse } → { enhancedDescription }`; `/api/ai/realtime-token` keeps `{ value, expires_at }`.
- The refine system/user prompts and the realtime session config values must be copied **verbatim** — they are quoted in full in the tasks below.
- Every mobile API call sends `Authorization: Bearer <PocketBase token>`; mobile services go through `ApiClient` (`lib/core/network/api_client.dart`), never raw `http` with hand-rolled headers.
- Only two new Flutter dependencies are allowed: `record` and `web_socket_channel`. No new npm dependencies in lisa (do NOT touch package.json/lockfiles — lockfile drift breaks the App Hosting deploy).
- Case UI permission gating is transcribed from `ROLE_PERMISSIONS` in `lisa/lib/types/collaboration.ts`: `owner` = everything; `admin` = `canEditCase` + `canManageCollaborators`, NOT delete, NOT granting/revoking the admin role; `approver` and `view` = read-only for case fields and members.
- Commit after every task, in the repo that task touched.

## File Structure

**lisa (backend):**

| File | Responsibility |
|---|---|
| `lib/ai-refine.ts` (create) | Refine prompts, post-processing, and the `generateText` call — single source shared by web + mobile refine routes |
| `__tests__/ai-refine.test.ts` (create) | Unit tests for the pure parts of ai-refine |
| `app/api/ai/refine/route.ts` (modify) | Web refine route: gains auth, delegates to lib/ai-refine |
| `components/assistant-chat.tsx` (modify, `handleImprove` ~line 2594) | Send the bearer token with the refine call |
| `app/api/mobile/ai/refine/route.ts` (create) | Mobile refine route: `{ text } → { enhancedText }` |
| `lib/voice/mint-realtime-token.ts` (create) | Ephemeral OpenAI client-secret minting, shared by web + mobile token routes |
| `__tests__/mint-realtime-token.test.ts` (create) | Unit tests for the mint helper |
| `app/api/ai/realtime-token/route.ts` (modify) | Web token route: delegates minting to the helper |
| `app/api/mobile/ai/realtime-token/route.ts` (create) | Mobile token route: bearer auth + `voice_access` gate |
| `app/api/mobile/cases/[id]/route.ts` (modify) | Add `clientEmail` + `notes` to the detail response |

**mobile (Flutter):**

| File | Responsibility |
|---|---|
| `lib/core/config/app_config.dart` (modify) | New base-URL consts: `casesApiBaseUrl`, `mobileAiApiBaseUrl` |
| `lib/features/cases/models/case_model.dart` (modify) | Add `clientEmail`, `notes`, `membershipRole`, `members` |
| `lib/features/cases/models/case_member.dart` (create) | `CaseMember` + `UserSearchResult` models |
| `lib/features/cases/models/case_permissions.dart` (create) | Role → UI permissions mapping (transcribed from ROLE_PERMISSIONS) |
| `lib/features/cases/models/case_constants.dart` (create) | The 15 case types + 4 status options |
| `lib/features/cases/services/case_service.dart` (rewrite) | All case API calls via ApiClient, incl. update/delete/members |
| `lib/features/cases/providers/case_provider.dart` (modify) | `createCase`, `refresh`, `handleCaseRemoved` on the notifier |
| `lib/features/cases/screens/cases_screen.dart` (create) | Case list: grouping, search, select, create |
| `lib/features/cases/screens/case_detail_screen.dart` (create) | Detail: edit fields, members, delete |
| `lib/core/router/app_router.dart` (modify) | `/cases` and `/cases/:caseId` routes + auth guard |
| `lib/features/chat/screens/chat_screen.dart` (modify) | Nav-bar case tap pushes `/cases` instead of the action sheet |
| `lib/features/chat/services/refine_service.dart` (create) | POST `/api/mobile/ai/refine` |
| `lib/features/chat/models/realtime_event.dart` (create) | Pure realtime event decoder + session-update builder |
| `lib/features/chat/services/realtime_transcription_service.dart` (create) | Token fetch, WebSocket, mic PCM streaming, transcript state |
| `lib/features/chat/widgets/voice_recording_bar.dart` (create) | Waveform + timer + cancel/done recording UI |
| `lib/features/chat/widgets/chat_input.dart` (modify) | Improve button, mic button, recording mode |
| `pubspec.yaml`, `ios/Runner/Info.plist`, `android/app/src/main/AndroidManifest.xml` (modify) | Voice deps + mic permissions |

Corresponding test files under `mobile/test/features/...` mirror the lib paths (existing convention).

---

### Task 1: lisa — extract `lib/ai-refine.ts`

**Files:**
- Create: `lib/ai-refine.ts`
- Test: `__tests__/ai-refine.test.ts`

**Interfaces:**
- Consumes: `gatewayModel()` from `@/lib/ai-gateway`, `generateText` from `ai` (both already in the repo).
- Produces: `REFINE_SYSTEM_PROMPT: string`, `buildRefineUserPrompt(text: string): string`, `postprocessRefinedText(text: string): string`, `refineText(text: string): Promise<string>` — Tasks 2 and 3 call `refineText`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/ai-refine.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  REFINE_SYSTEM_PROMPT,
  buildRefineUserPrompt,
  postprocessRefinedText,
} from '@/lib/ai-refine'

describe('postprocessRefinedText', () => {
  it('trims whitespace', () => {
    expect(postprocessRefinedText('  hello  ')).toBe('hello')
  })
  it('strips a single leading/trailing quote pair', () => {
    expect(postprocessRefinedText('"quoted text"')).toBe('quoted text')
    expect(postprocessRefinedText("'quoted text'")).toBe('quoted text')
  })
  it('keeps interior quotes', () => {
    expect(postprocessRefinedText('say "hi" now')).toBe('say "hi" now')
  })
})

describe('buildRefineUserPrompt', () => {
  it('embeds the raw text in quotes', () => {
    const prompt = buildRefineUserPrompt('draft a lease')
    expect(prompt).toContain('"draft a lease"')
    expect(prompt).toContain('Please enhance this description')
  })
})

describe('REFINE_SYSTEM_PROMPT', () => {
  it('keeps the legal-assistant instruction verbatim', () => {
    expect(REFINE_SYSTEM_PROMPT).toContain('You are an expert legal assistant')
    expect(REFINE_SYSTEM_PROMPT).toContain('Return ONLY the enhanced description')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run (from the lisa repo root): `npx vitest run __tests__/ai-refine.test.ts`
Expected: FAIL — cannot resolve `@/lib/ai-refine`.

- [ ] **Step 3: Write the implementation**

Create `lib/ai-refine.ts`. The two prompts are copied **verbatim** from the current `app/api/ai/refine/route.ts` (including the trailing space after `description: ` in the user prompt):

```ts
import { generateText } from 'ai';
import { gatewayModel } from '@/lib/ai-gateway';

/**
 * Shared "improve this message" refinement used by the web composer
 * (/api/ai/refine) and the mobile app (/api/mobile/ai/refine). The prompt and
 * post-processing are byte-identical to the original web route so both
 * surfaces produce the same output.
 */

export const REFINE_SYSTEM_PROMPT = `You are an expert legal assistant helping users to write better descriptions. Enhance the description to be more detailed and comprehensive:

Guidelines:
- Ensure the description is relevant to the content provided
- Ensure the description is concise and to the point
- Ensure the description is grammatically correct and easy to understand
- Ensure the description is engaging and interesting
- Ensure the description is detailed and comprehensive
- Ensure the description is specific and actionable
- Ensure the description is easy to understand
- Ensure the description is grammatically correct
- Ensure the description is not too long or too short

Return ONLY the enhanced description no other text or formatting or explanation.
`;

export function buildRefineUserPrompt(text: string): string {
  return `Please enhance this description: 

"${text}"

Return the enhanced description only no other text or formatting or explanation.`;
}

export function postprocessRefinedText(text: string): string {
  return text.trim().replace(/^["']|["']$/g, '');
}

export async function refineText(text: string): Promise<string> {
  const result = await generateText({
    model: gatewayModel(),
    system: REFINE_SYSTEM_PROMPT,
    prompt: buildRefineUserPrompt(text),
    temperature: 0.1,
  });
  return postprocessRefinedText(result.text);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run __tests__/ai-refine.test.ts`
Expected: PASS (3 describe blocks, all green).

- [ ] **Step 5: Commit**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/lisa
git add lib/ai-refine.ts __tests__/ai-refine.test.ts
git commit -m "refactor(ai): extract shared refine helper from /api/ai/refine"
```

---

### Task 2: lisa — auth on web refine route + composer bearer header

**Files:**
- Modify: `app/api/ai/refine/route.ts` (full rewrite, 53 lines)
- Modify: `components/assistant-chat.tsx` (the `handleImprove` callback, ~line 2594)

**Interfaces:**
- Consumes: `refineText` from Task 1; `pocketbaseUrl`, `setupPocketBaseAuth` from `@/lib/assistant-utils` (existing — same pattern as `app/api/ai/realtime-token/route.ts`).
- Produces: unchanged wire contract `{ lastResponse } → { enhancedDescription }`, now returning 401 without a valid bearer token.

- [ ] **Step 1: Rewrite the route**

Replace the entire contents of `app/api/ai/refine/route.ts` with:

```ts
import { NextRequest, NextResponse } from 'next/server';
import PocketBase from 'pocketbase';
import { pocketbaseUrl, setupPocketBaseAuth } from '@/lib/assistant-utils';
import { refineText } from '@/lib/ai-refine';

export async function POST(req: NextRequest) {
  try {
    // An LLM call costs money — require a logged-in user, like every
    // sibling /api/ai/* route.
    const pb = new PocketBase(pocketbaseUrl);
    setupPocketBaseAuth(pb, req.headers.get('Authorization'));
    if (!pb.authStore.isValid || !pb.authStore.record?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { lastResponse } = await req.json();

    if (!lastResponse || typeof lastResponse !== 'string') {
      return NextResponse.json({
        error: 'Last response is required and must be a string'
      }, { status: 400 });
    }

    const enhanced = await refineText(lastResponse);
    return NextResponse.json({ enhancedDescription: enhanced }, { status: 200 });
  } catch (error) {
    console.error('Error enhancing description:', error);

    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}
```

- [ ] **Step 2: Send the bearer from the web composer**

In `components/assistant-chat.tsx`, inside `handleImprove` (~line 2599), change the fetch headers from:

```ts
        headers: {
          'Content-Type': 'application/json',
        },
```

to:

```ts
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${pb.authStore.token}`,
        },
```

`assistant-chat.tsx` already imports the PocketBase singleton — verify with `grep -n "from '@/lib/pocketbase'" components/assistant-chat.tsx`; if (and only if) there is no import, add `import pb from '@/lib/pocketbase';` alongside the other imports at the top.

- [ ] **Step 3: Verify types and tests**

Run: `npx tsc --noEmit && npx vitest run __tests__/ai-refine.test.ts`
Expected: tsc silent, tests PASS.

- [ ] **Step 4: Commit**

```bash
git add app/api/ai/refine/route.ts components/assistant-chat.tsx
git commit -m "fix(ai): require auth on /api/ai/refine and send bearer from composer"
```

---

### Task 3: lisa — mobile refine route

**Files:**
- Create: `app/api/mobile/ai/refine/route.ts`

**Interfaces:**
- Consumes: `createAuthenticatedPB`, `handleAuthError`, `AuthError` from `app/api/mobile/_lib/auth.ts`; `refineText` from Task 1.
- Produces: `POST /api/mobile/ai/refine` with `{ text: string } → 200 { enhancedText: string }` | `400/401/500 { error }`. Task 11 (Flutter `RefineService`) is the consumer.

- [ ] **Step 1: Write the route**

Create `app/api/mobile/ai/refine/route.ts`:

```ts
import { createAuthenticatedPB, handleAuthError, AuthError } from '../../_lib/auth';
import { refineText } from '@/lib/ai-refine';

export const maxDuration = 60;

/**
 * POST /api/mobile/ai/refine
 *
 * Rewrites a drafted composer message to be clearer and more detailed.
 * Mirrors the web /api/ai/refine behavior with the mobile auth convention.
 *
 * Request:  { "text": string }
 * Response: { "enhancedText": string }
 */
export async function POST(req: Request) {
  try {
    const { pb } = createAuthenticatedPB(req);
    // createAuthenticatedPB only decodes the JWT. Unlike the data routes,
    // this route makes no PocketBase call that would reject a forged token,
    // so validate explicitly before spending LLM tokens.
    try {
      await pb.collection('users').authRefresh();
    } catch {
      throw new AuthError('Invalid or expired token');
    }

    const body = await req.json().catch(() => ({}));
    const text = typeof body?.text === 'string' ? body.text : '';
    if (!text.trim()) {
      return Response.json(
        { error: 'text is required and must be a non-empty string' },
        { status: 400 },
      );
    }

    const enhancedText = await refineText(text);
    return Response.json({ enhancedText });
  } catch (error: any) {
    const authResponse = handleAuthError(error);
    if (authResponse) return authResponse;

    console.error('Error refining text:', error);
    return Response.json(
      { error: error?.message || 'Failed to refine text' },
      { status: 500 },
    );
  }
}
```

- [ ] **Step 2: Verify types**

Run: `npx tsc --noEmit`
Expected: silent.

- [ ] **Step 3: Commit**

```bash
git add app/api/mobile/ai/refine/route.ts
git commit -m "feat(mobile-api): add authenticated /api/mobile/ai/refine route"
```

---

### Task 4: lisa — shared realtime-token minting + mobile token route

**Files:**
- Create: `lib/voice/mint-realtime-token.ts`
- Test: `__tests__/mint-realtime-token.test.ts`
- Modify: `app/api/ai/realtime-token/route.ts` (replace the inline mint block)
- Create: `app/api/mobile/ai/realtime-token/route.ts`

**Interfaces:**
- Consumes: `REALTIME_TRANSCRIPTION_SESSION`, `REALTIME_TOKEN_TTL_SECONDS` from `@/lib/voice/realtime-config`; mobile auth lib; `assertCapabilityEnabled`, `capabilityErrorBody` from `@/lib/capabilities/capabilities-server`.
- Produces: `mintRealtimeClientSecret(): Promise<{ value: string; expires_at: string | null }>` (throws `RealtimeMintError` with `.status` 503/502); `POST /api/mobile/ai/realtime-token` → `{ value, expires_at }` | 401 | 403 (no `voice_access`). Task 14 (Flutter) is the consumer.

- [ ] **Step 1: Write the failing test**

Create `__tests__/mint-realtime-token.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mintRealtimeClientSecret, RealtimeMintError } from '@/lib/voice/mint-realtime-token'
import {
  REALTIME_TRANSCRIPTION_SESSION,
  REALTIME_TOKEN_TTL_SECONDS,
} from '@/lib/voice/realtime-config'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('mintRealtimeClientSecret', () => {
  it('throws 503 when OPENAI_API_KEY is missing', async () => {
    vi.stubEnv('OPENAI_API_KEY', '')
    await expect(mintRealtimeClientSecret()).rejects.toMatchObject({ status: 503 })
  })

  it('posts the shared session config and returns the secret', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ value: 'ek_abc', expires_at: '2026-08-14T00:10:00Z' }),
      { status: 200 },
    ))
    vi.stubGlobal('fetch', fetchMock)

    const secret = await mintRealtimeClientSecret()
    expect(secret).toEqual({ value: 'ek_abc', expires_at: '2026-08-14T00:10:00Z' })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/realtime/client_secrets')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body.session).toEqual(REALTIME_TRANSCRIPTION_SESSION)
    expect(body.expires_after).toEqual({ anchor: 'created_at', seconds: REALTIME_TOKEN_TTL_SECONDS })
  })

  it('throws 502 on upstream failure', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })))
    await expect(mintRealtimeClientSecret()).rejects.toBeInstanceOf(RealtimeMintError)
  })

  it('throws 502 when the response has no value', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    await expect(mintRealtimeClientSecret()).rejects.toMatchObject({ status: 502 })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run __tests__/mint-realtime-token.test.ts`
Expected: FAIL — cannot resolve `@/lib/voice/mint-realtime-token`.

- [ ] **Step 3: Write the mint helper**

Create `lib/voice/mint-realtime-token.ts` (logic moved verbatim from the web route):

```ts
import {
  REALTIME_TRANSCRIPTION_SESSION,
  REALTIME_TOKEN_TTL_SECONDS,
} from '@/lib/voice/realtime-config'

export class RealtimeMintError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'RealtimeMintError'
    this.status = status
  }
}

/**
 * Exchange the server's OPENAI_API_KEY for a short-lived `ek_...` client
 * secret scoped to a transcription-only Realtime session. Shared by the web
 * (/api/ai/realtime-token) and mobile (/api/mobile/ai/realtime-token) routes.
 */
export async function mintRealtimeClientSecret(): Promise<{ value: string; expires_at: string | null }> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new RealtimeMintError('Voice input is not configured', 503)

  const res = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      expires_after: { anchor: 'created_at', seconds: REALTIME_TOKEN_TTL_SECONDS },
      session: REALTIME_TRANSCRIPTION_SESSION,
    }),
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    console.error('Realtime client secret mint failed:', res.status, detail)
    throw new RealtimeMintError('Could not start voice input', 502)
  }

  const data = await res.json()
  if (!data?.value) {
    console.error('Realtime client secret response missing value:', data)
    throw new RealtimeMintError('Could not start voice input', 502)
  }

  return { value: data.value, expires_at: data.expires_at ?? null }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run __tests__/mint-realtime-token.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Refactor the web route onto the helper**

In `app/api/ai/realtime-token/route.ts`:
- Remove the import of `REALTIME_TRANSCRIPTION_SESSION` / `REALTIME_TOKEN_TTL_SECONDS` and add `import { mintRealtimeClientSecret, RealtimeMintError } from '@/lib/voice/mint-realtime-token'`.
- Replace everything from `const apiKey = process.env.OPENAI_API_KEY` down to `return Response.json({ value: data.value, expires_at: data.expires_at ?? null })` (lines 34–63) with:

```ts
    const secret = await mintRealtimeClientSecret()
    return Response.json(secret)
```

- In the catch block, before the `capabilityErrorBody` check, add:

```ts
    if (error instanceof RealtimeMintError) {
      return Response.json({ error: error.message }, { status: error.status })
    }
```

(The doc comment, auth block, and capability gate stay untouched.)

- [ ] **Step 6: Write the mobile token route**

Create `app/api/mobile/ai/realtime-token/route.ts`:

```ts
import { createAuthenticatedPB, handleAuthError, AuthError } from '../../_lib/auth'
import { assertCapabilityEnabled, capabilityErrorBody } from '@/lib/capabilities/capabilities-server'
import { mintRealtimeClientSecret, RealtimeMintError } from '@/lib/voice/mint-realtime-token'

export const maxDuration = 30

/**
 * POST /api/mobile/ai/realtime-token
 *
 * Mints a short-lived OpenAI Realtime client secret for live voice
 * transcription in the mobile composer. Mirrors /api/ai/realtime-token with
 * the mobile bearer-auth convention. Returns { value, expires_at }.
 */
export async function POST(req: Request) {
  try {
    const { pb } = createAuthenticatedPB(req)
    // A realtime session costs money per minute — verify the token against
    // PocketBase before minting (decode alone accepts forged tokens).
    try {
      await pb.collection('users').authRefresh()
    } catch {
      throw new AuthError('Invalid or expired token')
    }
    await assertCapabilityEnabled(pb, 'voice_access')

    const secret = await mintRealtimeClientSecret()
    return Response.json(secret)
  } catch (error: any) {
    const authResponse = handleAuthError(error)
    if (authResponse) return authResponse

    const capability = capabilityErrorBody(error)
    if (capability) return Response.json(capability, { status: 403 })

    if (error instanceof RealtimeMintError) {
      return Response.json({ error: error.message }, { status: error.status })
    }

    console.error('Mobile realtime token error:', error)
    return Response.json(
      { error: error?.message || 'Could not start voice input' },
      { status: 500 },
    )
  }
}
```

- [ ] **Step 7: Verify**

Run: `npx tsc --noEmit && npx vitest run`
Expected: tsc silent; full suite PASS (including the pre-existing `voice-realtime-config.test.ts`).

- [ ] **Step 8: Commit**

```bash
git add lib/voice/mint-realtime-token.ts __tests__/mint-realtime-token.test.ts \
  app/api/ai/realtime-token/route.ts app/api/mobile/ai/realtime-token/route.ts
git commit -m "feat(mobile-api): add /api/mobile/ai/realtime-token with shared mint helper"
```

---

### Task 5: lisa — expose clientEmail + notes on mobile case detail

**Files:**
- Modify: `app/api/mobile/cases/[id]/route.ts` (the response object, lines 28–43)

**Interfaces:**
- Produces: the GET response gains `clientEmail` and `notes` (both `string | null`). Tasks 6/10 (Flutter model + detail screen) consume them. `membershipRole` and `collaborators` are already returned — no change there.

- [ ] **Step 1: Add the two fields**

In the `Response.json({...})` object, directly after the `clientName` line, add:

```ts
      clientEmail: record.clientEmail || null,
      notes: record.notes || null,
```

- [ ] **Step 2: Verify types**

Run: `npx tsc --noEmit`
Expected: silent.

- [ ] **Step 3: Commit**

```bash
git add app/api/mobile/cases/[id]/route.ts
git commit -m "feat(mobile-api): return clientEmail and notes in case detail"
```

---

### Task 6: mobile — config consts, case models, permissions

**Files:**
- Modify: `lib/core/config/app_config.dart`
- Modify: `lib/features/cases/models/case_model.dart`
- Create: `lib/features/cases/models/case_member.dart`
- Create: `lib/features/cases/models/case_permissions.dart`
- Create: `lib/features/cases/models/case_constants.dart`
- Test: `test/features/cases/models/case_model_test.dart`, `test/features/cases/models/case_permissions_test.dart`

**Interfaces:**
- Produces: `AppConfig.casesApiBaseUrl`, `AppConfig.mobileAiApiBaseUrl`; `CaseMember{id,name,email,role}`, `UserSearchResult{id,name,email}`; `CasePermissions.forRole(String? role)` with bools `canEditCase, canManageCollaborators, canDeleteCase, canGrantAdmin`; `CaseModel` gains `clientEmail, notes, membershipRole, members`; consts `kCaseTypes` (15 entries), `kCaseStatusOptions` (4 entries), `kAssignableRoles = ['view','approver','admin']`. Tasks 7–10 consume all of these.

- [ ] **Step 0: Create the mobile feature branch**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/mobile
git checkout -b feat/cases-improve-voice
```

- [ ] **Step 1: Write the failing tests**

Create `test/features/cases/models/case_model_test.dart`:

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:councilgpt/features/cases/models/case_model.dart';

void main() {
  test('fromJson parses collaboration fields', () {
    final model = CaseModel.fromJson({
      'id': 'c1',
      'name': 'Estate of Rao',
      'caseType': 'Family Law',
      'status': 'Open',
      'clientEmail': 'rao@example.com',
      'notes': 'call Monday',
      'membershipRole': 'admin',
      'collaborators': [
        {'id': 'u2', 'name': 'Asha', 'email': 'asha@example.com', 'role': 'view'},
      ],
    });
    expect(model.clientEmail, 'rao@example.com');
    expect(model.notes, 'call Monday');
    expect(model.membershipRole, 'admin');
    expect(model.members, hasLength(1));
    expect(model.members!.first.email, 'asha@example.com');
    expect(model.members!.first.role, 'view');
  });

  test('fromJson prefers members over collaborators when both present', () {
    final model = CaseModel.fromJson({
      'id': 'c1',
      'members': [
        {'id': 'u3', 'name': 'Ben', 'email': 'ben@example.com', 'role': 'admin'},
      ],
      'collaborators': [],
    });
    expect(model.members!.single.id, 'u3');
  });

  test('fromJson tolerates missing collaboration fields', () {
    final model = CaseModel.fromJson({'id': 'c1', 'name': 'X', 'caseType': 'Other', 'status': 'Open'});
    expect(model.membershipRole, isNull);
    expect(model.members, isNull);
  });
}
```

Create `test/features/cases/models/case_permissions_test.dart`:

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:councilgpt/features/cases/models/case_permissions.dart';

void main() {
  // Transcribed from ROLE_PERMISSIONS in lisa/lib/types/collaboration.ts.
  test('owner can do everything', () {
    final p = CasePermissions.forRole('owner');
    expect(p.canEditCase, isTrue);
    expect(p.canManageCollaborators, isTrue);
    expect(p.canDeleteCase, isTrue);
    expect(p.canGrantAdmin, isTrue);
  });

  test('admin edits and manages members but cannot delete or grant admin', () {
    final p = CasePermissions.forRole('admin');
    expect(p.canEditCase, isTrue);
    expect(p.canManageCollaborators, isTrue);
    expect(p.canDeleteCase, isFalse);
    expect(p.canGrantAdmin, isFalse);
  });

  for (final role in ['approver', 'view', null, 'garbage']) {
    test('$role is read-only', () {
      final p = CasePermissions.forRole(role);
      expect(p.canEditCase, isFalse);
      expect(p.canManageCollaborators, isFalse);
      expect(p.canDeleteCase, isFalse);
      expect(p.canGrantAdmin, isFalse);
    });
  }
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/features/cases/models/`
Expected: FAIL — `case_permissions.dart` missing; `CaseModel` has no `clientEmail`.

- [ ] **Step 3: Implement**

In `lib/core/config/app_config.dart`, after the `mobileCasesApiBaseUrl` const, add:

```dart
  /// Web Cases API base URL. Case update/delete and member management reuse
  /// the web app's bearer-authenticated routes rather than /api/mobile.
  static const String casesApiBaseUrl = '$apiHost/api/cases';

  /// Mobile AI API base URL (message refine + voice realtime token)
  static const String mobileAiApiBaseUrl = '$apiHost/api/mobile/ai';
```

Create `lib/features/cases/models/case_member.dart`:

```dart
/// A collaborator on a case, as returned by the case detail / members APIs.
class CaseMember {
  final String id;
  final String name;
  final String email;
  final String role; // 'owner' | 'admin' | 'approver' | 'view'

  CaseMember({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
  });

  factory CaseMember.fromJson(Map<String, dynamic> json) => CaseMember(
        id: json['id'] as String? ?? '',
        name: json['name'] as String? ?? '',
        email: json['email'] as String? ?? '',
        role: json['role'] as String? ?? 'view',
      );
}

/// A user found by the member email search (not yet a member).
class UserSearchResult {
  final String id;
  final String name;
  final String email;

  UserSearchResult({required this.id, required this.name, required this.email});

  factory UserSearchResult.fromJson(Map<String, dynamic> json) => UserSearchResult(
        id: json['id'] as String? ?? '',
        name: json['name'] as String? ?? '',
        email: json['email'] as String? ?? '',
      );
}
```

Create `lib/features/cases/models/case_permissions.dart`:

```dart
/// UI-side mirror of ROLE_PERMISSIONS in lisa/lib/types/collaboration.ts.
/// The server matrix is the source of truth and enforces everything; this
/// only decides which controls to show. Keep in sync when the matrix changes.
class CasePermissions {
  final bool canEditCase;
  final bool canManageCollaborators;
  final bool canDeleteCase;
  final bool canGrantAdmin;

  const CasePermissions._({
    required this.canEditCase,
    required this.canManageCollaborators,
    required this.canDeleteCase,
    required this.canGrantAdmin,
  });

  factory CasePermissions.forRole(String? role) {
    switch (role) {
      case 'owner':
        return const CasePermissions._(
          canEditCase: true,
          canManageCollaborators: true,
          canDeleteCase: true,
          canGrantAdmin: true,
        );
      case 'admin':
        return const CasePermissions._(
          canEditCase: true,
          canManageCollaborators: true,
          canDeleteCase: false,
          canGrantAdmin: false,
        );
      default: // 'approver', 'view', null, unknown
        return const CasePermissions._(
          canEditCase: false,
          canManageCollaborators: false,
          canDeleteCase: false,
          canGrantAdmin: false,
        );
    }
  }
}
```

Create `lib/features/cases/models/case_constants.dart` (values copied verbatim from `CASE_TYPES` / `STATUS_OPTIONS` in lisa `components/case-switcher.tsx`):

```dart
/// Case type options — mirror CASE_TYPES in lisa components/case-switcher.tsx.
const List<String> kCaseTypes = [
  'Civil Litigation',
  'Criminal Defense',
  'Family Law',
  'Corporate Law',
  'Real Estate',
  'Intellectual Property',
  'Employment Law',
  'Tax Law',
  'Bankruptcy',
  'Personal Injury',
  'Immigration',
  'Environmental Law',
  'Constitutional Law',
  'Administrative Law',
  'Other',
];

/// Case status options — mirror STATUS_OPTIONS in the lisa web app.
const List<String> kCaseStatusOptions = ['Open', 'Closed', 'On Hold', 'Pending'];

/// Roles that can be granted to a collaborator (owner is implicit).
const List<String> kAssignableRoles = ['view', 'approver', 'admin'];
```

In `lib/features/cases/models/case_model.dart`, add the import and four fields. Final file:

```dart
import 'case_member.dart';

/// Represents a legal case in CouncilGPT
class CaseModel {
  final String id;
  final String name;
  final String caseType;
  final String status;
  final String? description;
  final String? clientName;
  final String? clientEmail;
  final String? notes;
  final String? lawyerId;
  final String? lawyerName;
  final String? summary;
  final String? nextSteps;
  final List<Map<String, dynamic>>? collaborators;
  /// The current user's effective role: 'owner' | 'admin' | 'approver' | 'view'.
  final String? membershipRole;
  final List<CaseMember>? members;
  final DateTime? created;
  final DateTime? updated;

  CaseModel({
    required this.id,
    required this.name,
    required this.caseType,
    required this.status,
    this.description,
    this.clientName,
    this.clientEmail,
    this.notes,
    this.lawyerId,
    this.lawyerName,
    this.summary,
    this.nextSteps,
    this.collaborators,
    this.membershipRole,
    this.members,
    this.created,
    this.updated,
  });

  factory CaseModel.fromJson(Map<String, dynamic> json) {
    // The mobile detail route calls them `collaborators`; the shared web case
    // routes call them `members`. Accept either.
    final memberJson =
        (json['members'] ?? json['collaborators']) as List<dynamic>?;
    return CaseModel(
      id: json['id'] as String,
      name: json['name'] as String? ?? '',
      caseType: json['caseType'] as String? ?? '',
      status: json['status'] as String? ?? 'Open',
      description: json['description'] as String?,
      clientName: json['clientName'] as String?,
      clientEmail: json['clientEmail'] as String?,
      notes: json['notes'] as String?,
      lawyerId: json['lawyerId'] as String?,
      lawyerName: json['lawyerName'] as String?,
      summary: json['summary'] as String?,
      nextSteps: json['nextSteps'] as String?,
      collaborators: (json['collaborators'] as List<dynamic>?)
          ?.map((e) => Map<String, dynamic>.from(e as Map))
          .toList(),
      membershipRole: json['membershipRole'] as String?,
      members: memberJson
          ?.map((e) => CaseMember.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(),
      created: json['created'] != null
          ? DateTime.tryParse(json['created'] as String)
          : null,
      updated: json['updated'] != null
          ? DateTime.tryParse(json['updated'] as String)
          : null,
    );
  }

  /// Short display name for the case selector
  String get displayName => name.isNotEmpty ? name : 'Untitled Case';
}
```

Note the `members over collaborators` test passes because `json['members'] ?? json['collaborators']` prefers `members`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `flutter test test/features/cases/models/ && flutter analyze`
Expected: all PASS, analyzer clean.

- [ ] **Step 5: Commit**

```bash
git add lib/core/config/app_config.dart lib/features/cases/models/ test/features/cases/models/
git commit -m "feat(cases): collaboration-aware case models, permissions, and API consts"
```

---

### Task 7: mobile — CaseService on ApiClient with manage endpoints

**Files:**
- Rewrite: `lib/features/cases/services/case_service.dart`
- Test: `test/features/cases/services/case_service_test.dart`

**Interfaces:**
- Consumes: `ApiClient` (`lib/core/network/api_client.dart` — `get/post/patch/delete`, `AuthenticationException`, `ApiException`); models from Task 6; `AppConfig.mobileCasesApiBaseUrl` + `AppConfig.casesApiBaseUrl`.
- Produces (Tasks 8–10 consume): `listCases() → Future<List<CaseModel>>`, `getCaseDetails(String) → Future<CaseModel>`, `createCase({required String name, required String caseType, String? clientName, String? description}) → Future<CaseModel>`, `updateCase(String caseId, Map<String, dynamic> fields) → Future<CaseModel>`, `deleteCase(String) → Future<void>`, `searchMembers(String caseId, String email) → Future<List<UserSearchResult>>`, `addMember(String caseId, String userId, String role) → Future<void>`, `updateMemberRole(String caseId, String userId, String role) → Future<void>`, `removeMember(String caseId, String userId) → Future<void>`.
- CRITICAL behavior change: on these routes a 403 means "no permission for this action", not "session dead" — so `CaseService` maps 401 → `AuthenticationException` (logout path) but 403 → `ApiException` (shown as an error, user stays logged in). Do NOT use `ApiClient.check`, which conflates them.

- [ ] **Step 1: Write the failing tests**

Create `test/features/cases/services/case_service_test.dart`:

```dart
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:councilgpt/core/network/api_client.dart';
import 'package:councilgpt/features/cases/services/case_service.dart';

CaseService serviceWith(MockClient client) => CaseService(
      apiClient: ApiClient(httpClient: client, tokenProvider: () => 'test-token'),
    );

void main() {
  test('listCases unwraps the cases array', () async {
    final service = serviceWith(MockClient((req) async {
      expect(req.url.path, '/api/mobile/cases/list');
      expect(req.headers['Authorization'], 'Bearer test-token');
      return http.Response(jsonEncode({'cases': [{'id': 'c1', 'name': 'A', 'caseType': 'Other', 'status': 'Open'}]}), 200);
    }));
    final cases = await service.listCases();
    expect(cases.single.id, 'c1');
  });

  test('updateCase PATCHes the shared web route and unwraps case', () async {
    final service = serviceWith(MockClient((req) async {
      expect(req.method, 'PATCH');
      expect(req.url.path, '/api/cases/c1');
      expect(jsonDecode(req.body), {'name': 'Renamed'});
      return http.Response(jsonEncode({'case': {'id': 'c1', 'name': 'Renamed', 'caseType': 'Other', 'status': 'Open', 'membershipRole': 'owner'}}), 200);
    }));
    final updated = await service.updateCase('c1', {'name': 'Renamed'});
    expect(updated.name, 'Renamed');
    expect(updated.membershipRole, 'owner');
  });

  test('403 surfaces as ApiException, not a logout', () async {
    final service = serviceWith(MockClient((req) async =>
        http.Response(jsonEncode({'error': 'Only the case owner can delete'}), 403)));
    expect(() => service.deleteCase('c1'), throwsA(isA<ApiException>()));
  });

  test('401 surfaces as AuthenticationException', () async {
    final service = serviceWith(MockClient((req) async => http.Response('{}', 401)));
    expect(() => service.listCases(), throwsA(isA<AuthenticationException>()));
  });

  test('addMember posts userId and role', () async {
    late Map<String, dynamic> sent;
    final service = serviceWith(MockClient((req) async {
      expect(req.url.path, '/api/cases/c1/members');
      sent = jsonDecode(req.body) as Map<String, dynamic>;
      return http.Response(jsonEncode({'member': {}}), 201);
    }));
    await service.addMember('c1', 'u9', 'approver');
    expect(sent, {'userId': 'u9', 'role': 'approver'});
  });

  test('searchMembers encodes the email query and parses users', () async {
    final service = serviceWith(MockClient((req) async {
      expect(req.url.path, '/api/cases/c1/member-search');
      expect(req.url.queryParameters['email'], 'a+b@x.com');
      return http.Response(jsonEncode({'users': [{'id': 'u1', 'name': 'A', 'email': 'a+b@x.com'}]}), 200);
    }));
    final users = await service.searchMembers('c1', 'a+b@x.com');
    expect(users.single.id, 'u1');
  });

  test('removeMember DELETEs the member route', () async {
    final service = serviceWith(MockClient((req) async {
      expect(req.method, 'DELETE');
      expect(req.url.path, '/api/cases/c1/members/u9');
      return http.Response(jsonEncode({'success': true}), 200);
    }));
    await service.removeMember('c1', 'u9');
  });
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/features/cases/services/case_service_test.dart`
Expected: FAIL — `CaseService` has no `apiClient` parameter / missing methods.

- [ ] **Step 3: Rewrite the service**

Replace the entire contents of `lib/features/cases/services/case_service.dart` with:

```dart
import 'dart:convert';
import 'package:http/http.dart' as http;
import '../../../core/config/app_config.dart';
import '../../../core/network/api_client.dart';
import '../models/case_member.dart';
import '../models/case_model.dart';

/// Case API service.
///
/// List/detail/create go to /api/mobile/cases; update/delete and member
/// management reuse the web app's bearer-authenticated /api/cases routes.
class CaseService {
  final ApiClient _api;

  CaseService({ApiClient? apiClient}) : _api = apiClient ?? ApiClient();

  static const String _mobileBase = AppConfig.mobileCasesApiBaseUrl;
  static const String _casesBase = AppConfig.casesApiBaseUrl;

  /// 401 = session gone (triggers logout upstream). 403 on case routes means
  /// "you lack permission for this action" and must NOT log the user out, so
  /// this deliberately does not use ApiClient.check.
  http.Response _check(http.Response res) {
    if (res.statusCode == 401) throw AuthenticationException();
    if (res.statusCode >= 400) throw ApiException(res.statusCode, res.body);
    return res;
  }

  /// GET /api/mobile/cases/list
  Future<List<CaseModel>> listCases() async {
    final res = _check(await _api.get(Uri.parse('$_mobileBase/list')));
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final casesJson = data['cases'] as List<dynamic>? ?? [];
    return casesJson
        .map((c) => CaseModel.fromJson(c as Map<String, dynamic>))
        .toList();
  }

  /// GET /api/mobile/cases/[id]
  Future<CaseModel> getCaseDetails(String caseId) async {
    final res = _check(await _api.get(Uri.parse('$_mobileBase/$caseId')));
    return CaseModel.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  /// POST /api/mobile/cases/create
  Future<CaseModel> createCase({
    required String name,
    required String caseType,
    String? clientName,
    String? description,
  }) async {
    final body = <String, dynamic>{'name': name, 'caseType': caseType};
    if (clientName != null) body['clientName'] = clientName;
    if (description != null) body['description'] = description;
    final res =
        _check(await _api.post(Uri.parse('$_mobileBase/create'), body: body));
    return CaseModel.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
  }

  /// PATCH /api/cases/[caseId] — whitelist-enforced server side.
  Future<CaseModel> updateCase(String caseId, Map<String, dynamic> fields) async {
    final res =
        _check(await _api.patch(Uri.parse('$_casesBase/$caseId'), body: fields));
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return CaseModel.fromJson(data['case'] as Map<String, dynamic>);
  }

  /// DELETE /api/cases/[caseId] — owner only (server enforced).
  Future<void> deleteCase(String caseId) async {
    _check(await _api.delete(Uri.parse('$_casesBase/$caseId')));
  }

  /// GET /api/cases/[caseId]/member-search?email=...
  Future<List<UserSearchResult>> searchMembers(String caseId, String email) async {
    final uri = Uri.parse('$_casesBase/$caseId/member-search')
        .replace(queryParameters: {'email': email});
    final res = _check(await _api.get(uri));
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    final users = data['users'] as List<dynamic>? ?? [];
    return users
        .map((u) => UserSearchResult.fromJson(u as Map<String, dynamic>))
        .toList();
  }

  /// POST /api/cases/[caseId]/members
  Future<void> addMember(String caseId, String userId, String role) async {
    _check(await _api.post(
      Uri.parse('$_casesBase/$caseId/members'),
      body: {'userId': userId, 'role': role},
    ));
  }

  /// PATCH /api/cases/[caseId]/members/[userId]
  Future<void> updateMemberRole(String caseId, String userId, String role) async {
    _check(await _api.patch(
      Uri.parse('$_casesBase/$caseId/members/$userId'),
      body: {'role': role},
    ));
  }

  /// DELETE /api/cases/[caseId]/members/[userId] — revokes (soft) server side.
  Future<void> removeMember(String caseId, String userId) async {
    _check(await _api.delete(Uri.parse('$_casesBase/$caseId/members/$userId')));
  }
}
```

Then fix the one knock-on: `lib/features/cases/providers/case_provider.dart` imports `AuthenticationException` from `../../chat/services/mobile_assistant_service.dart`; the service no longer re-exports anything, but the provider's import is its own. Verify `AuthenticationException` used by the provider still resolves — it comes from `mobile_assistant_service.dart`, which re-declares or re-exports it. If the analyzer reports a type mismatch (provider catching a different `AuthenticationException` than the one `ApiClient` throws), change the provider's import to `import '../../../core/network/api_client.dart';` and remove the unused `mobile_assistant_service.dart` import. Run `flutter analyze` to confirm.

- [ ] **Step 4: Run tests to verify they pass**

Run: `flutter test test/features/cases/ && flutter analyze`
Expected: PASS, analyzer clean.

- [ ] **Step 5: Commit**

```bash
git add lib/features/cases/services/case_service.dart lib/features/cases/providers/case_provider.dart test/features/cases/services/
git commit -m "feat(cases): case update/delete/member APIs on the shared ApiClient"
```

---

### Task 8: mobile — CaseListNotifier mutations

**Files:**
- Modify: `lib/features/cases/providers/case_provider.dart`
- Test: `test/features/cases/providers/case_provider_test.dart`

**Interfaces:**
- Consumes: `CaseService` from Task 7 (overridable via the existing `caseServiceProvider`).
- Produces (Tasks 9–10 consume): on `CaseListNotifier` — `createCase({required String name, required String caseType, String? clientName, String? description}) → Future<CaseModel>` (creates, reloads, selects the new case), `refresh() → Future<void>` (alias of `loadCases`), `handleCaseRemoved(String caseId) → Future<void>` (drops the case from state; if it was selected, persists and selects the first remaining case or null).

- [ ] **Step 1: Write the failing test**

Create `test/features/cases/providers/case_provider_test.dart`:

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:councilgpt/features/cases/models/case_model.dart';
import 'package:councilgpt/features/cases/providers/case_provider.dart';
import 'package:councilgpt/features/cases/services/case_service.dart';

class _FakeCaseService extends CaseService {
  _FakeCaseService(this.cases);
  List<CaseModel> cases;
  int createCalls = 0;

  @override
  Future<List<CaseModel>> listCases() async => List.of(cases);

  @override
  Future<CaseModel> createCase({
    required String name,
    required String caseType,
    String? clientName,
    String? description,
  }) async {
    createCalls++;
    final created = CaseModel(id: 'new1', name: name, caseType: caseType, status: 'Open');
    cases = [created, ...cases];
    return created;
  }
}

CaseModel _c(String id) => CaseModel(id: id, name: 'Case $id', caseType: 'Other', status: 'Open');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('handleCaseRemoved reselects the first remaining case', () async {
    SharedPreferences.setMockInitialValues({'selected_case_id': 'b'});
    final container = ProviderContainer(overrides: [
      caseServiceProvider.overrideWithValue(_FakeCaseService([_c('a'), _c('b')])),
    ]);
    addTearDown(container.dispose);

    final notifier = container.read(caseListNotifierProvider.notifier);
    await notifier.loadCases();
    expect(container.read(caseListNotifierProvider).selectedCaseId, 'b');

    await notifier.handleCaseRemoved('b');
    final state = container.read(caseListNotifierProvider);
    expect(state.cases.map((c) => c.id), ['a']);
    expect(state.selectedCaseId, 'a');
  });

  test('handleCaseRemoved of last case clears selection', () async {
    SharedPreferences.setMockInitialValues({});
    final container = ProviderContainer(overrides: [
      caseServiceProvider.overrideWithValue(_FakeCaseService([_c('a')])),
    ]);
    addTearDown(container.dispose);

    final notifier = container.read(caseListNotifierProvider.notifier);
    await notifier.loadCases();
    await notifier.handleCaseRemoved('a');
    expect(container.read(caseListNotifierProvider).selectedCaseId, isNull);
    expect(container.read(caseListNotifierProvider).cases, isEmpty);
  });

  test('createCase reloads and selects the new case', () async {
    SharedPreferences.setMockInitialValues({});
    final fake = _FakeCaseService([_c('a')]);
    final container = ProviderContainer(overrides: [
      caseServiceProvider.overrideWithValue(fake),
    ]);
    addTearDown(container.dispose);

    final notifier = container.read(caseListNotifierProvider.notifier);
    await notifier.loadCases();
    final created = await notifier.createCase(name: 'New Matter', caseType: 'Tax Law');
    expect(created.id, 'new1');
    expect(fake.createCalls, 1);
    expect(container.read(caseListNotifierProvider).selectedCaseId, 'new1');
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `flutter test test/features/cases/providers/case_provider_test.dart`
Expected: FAIL — `handleCaseRemoved` / `createCase` undefined on the notifier.

- [ ] **Step 3: Implement**

In `lib/features/cases/providers/case_provider.dart`, add to `CaseListNotifier` (after `selectCase`):

```dart
  /// Create a case, reload the list, and select the new case.
  Future<CaseModel> createCase({
    required String name,
    required String caseType,
    String? clientName,
    String? description,
  }) async {
    final created = await _caseService.createCase(
      name: name,
      caseType: caseType,
      clientName: clientName,
      description: description,
    );
    await loadCases();
    await selectCase(created.id);
    return created;
  }

  /// Re-fetch the case list (after edits/membership changes).
  Future<void> refresh() => loadCases();

  /// Remove a deleted (or no-longer-accessible) case from state. If it was
  /// the selected case, fall back to the first remaining one.
  Future<void> handleCaseRemoved(String caseId) async {
    final remaining = state.cases.where((c) => c.id != caseId).toList();
    var selected = state.selectedCaseId;
    if (selected == caseId) {
      selected = remaining.isNotEmpty ? remaining.first.id : null;
      try {
        final prefs = await SharedPreferences.getInstance();
        if (selected != null) {
          await prefs.setString(_selectedCaseKey, selected);
        } else {
          await prefs.remove(_selectedCaseKey);
        }
      } catch (_) {}
    }
    // copyWith uses `??` and can't null the selection — build state directly.
    state = CaseListState(
      cases: remaining,
      selectedCaseId: selected,
      isLoading: false,
    );
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `flutter test test/features/cases/ && flutter analyze`
Expected: PASS, analyzer clean.

- [ ] **Step 5: Commit**

```bash
git add lib/features/cases/providers/case_provider.dart test/features/cases/providers/
git commit -m "feat(cases): notifier mutations for create, refresh, and case removal"
```

---

### Task 9: mobile — CasesScreen, routes, and nav-bar entry

**Files:**
- Create: `lib/features/cases/screens/cases_screen.dart`
- Modify: `lib/core/router/app_router.dart`
- Modify: `lib/features/chat/screens/chat_screen.dart` (`_showCaseSelector`, line ~98)
- Test: `test/features/cases/screens/cases_screen_test.dart`

**Interfaces:**
- Consumes: `caseListNotifierProvider` + notifier methods from Task 8; `kCaseTypes` from Task 6; go_router.
- Produces: routes `/cases` (list) and `/cases/:caseId` (detail — screen built in Task 10; the router entry is added HERE and imports `case_detail_screen.dart`, so Task 10's file must exist for the router to compile — this task creates a minimal placeholder screen that Task 10 replaces).

- [ ] **Step 1: Create the cases screen**

Create `lib/features/cases/screens/cases_screen.dart`:

```dart
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart' show Theme;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/design/tokens.dart';
import '../../../shared/widgets/toast_overlay.dart';
import '../models/case_constants.dart';
import '../models/case_model.dart';
import '../providers/case_provider.dart';

/// Full-screen case list: select a case for chat, open details, create new.
class CasesScreen extends ConsumerStatefulWidget {
  const CasesScreen({super.key});

  @override
  ConsumerState<CasesScreen> createState() => _CasesScreenState();
}

class _CasesScreenState extends ConsumerState<CasesScreen> {
  String _query = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(caseListNotifierProvider.notifier).refresh();
    });
  }

  List<CaseModel> _filtered(List<CaseModel> cases) {
    if (_query.trim().isEmpty) return cases;
    final q = _query.toLowerCase();
    return cases
        .where((c) =>
            c.displayName.toLowerCase().contains(q) ||
            c.caseType.toLowerCase().contains(q) ||
            (c.clientName ?? '').toLowerCase().contains(q))
        .toList();
  }

  void _select(CaseModel c) {
    HapticFeedback.selectionClick();
    ref.read(caseListNotifierProvider.notifier).selectCase(c.id);
    context.pop();
  }

  Future<void> _openCreateSheet() async {
    final created = await Navigator.of(context).push<bool>(
      CupertinoPageRoute(builder: (_) => const _CreateCaseScreen(), fullscreenDialog: true),
    );
    if (created == true && mounted) {
      ToastOverlay.show(context, message: 'Case created');
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(caseListNotifierProvider);
    final palette = LisaPalette.of(context);
    final cases = _filtered(state.cases);
    final open = cases.where((c) => c.status == 'Open').toList();
    final other = cases.where((c) => c.status != 'Open').toList();

    return CupertinoPageScaffold(
      backgroundColor: palette.bg,
      navigationBar: CupertinoNavigationBar(
        middle: const Text('Cases'),
        trailing: CupertinoButton(
          padding: EdgeInsets.zero,
          onPressed: _openCreateSheet,
          child: const Icon(CupertinoIcons.plus),
        ),
      ),
      child: SafeArea(
        child: CustomScrollView(
          slivers: [
            CupertinoSliverRefreshControl(
              onRefresh: () =>
                  ref.read(caseListNotifierProvider.notifier).refresh(),
            ),
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                child: CupertinoSearchTextField(
                  placeholder: 'Search cases',
                  onChanged: (v) => setState(() => _query = v),
                ),
              ),
            ),
            if (state.isLoading && state.cases.isEmpty)
              const SliverFillRemaining(
                child: Center(child: CupertinoActivityIndicator()),
              )
            else if (cases.isEmpty)
              SliverFillRemaining(
                child: Center(
                  child: Text(
                    _query.isEmpty
                        ? 'No cases yet. Tap + to create one.'
                        : 'No cases match "$_query".',
                    style: TextStyle(color: palette.textMuted),
                  ),
                ),
              )
            else ...[
              if (open.isNotEmpty) ...[
                _sectionHeader('Open'),
                _caseList(open, state.selectedCaseId),
              ],
              if (other.isNotEmpty) ...[
                _sectionHeader('Closed / On Hold / Pending'),
                _caseList(other, state.selectedCaseId),
              ],
            ],
            const SliverToBoxAdapter(child: SizedBox(height: 24)),
          ],
        ),
      ),
    );
  }

  Widget _sectionHeader(String title) {
    final palette = LisaPalette.of(context);
    return SliverToBoxAdapter(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 6),
        child: Text(
          title.toUpperCase(),
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            letterSpacing: 0.6,
            color: palette.textMuted,
          ),
        ),
      ),
    );
  }

  Widget _caseList(List<CaseModel> cases, String? selectedId) {
    return SliverList(
      delegate: SliverChildBuilderDelegate(
        (context, i) => _CaseRow(
          caseModel: cases[i],
          isSelected: cases[i].id == selectedId,
          onSelect: () => _select(cases[i]),
          onDetail: () => context.push('/cases/${cases[i].id}'),
        ),
        childCount: cases.length,
      ),
    );
  }
}

class _CaseRow extends StatelessWidget {
  final CaseModel caseModel;
  final bool isSelected;
  final VoidCallback onSelect;
  final VoidCallback onDetail;

  const _CaseRow({
    required this.caseModel,
    required this.isSelected,
    required this.onSelect,
    required this.onDetail,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final palette = LisaPalette.of(context);
    final subtitle = [
      caseModel.caseType,
      if ((caseModel.clientName ?? '').isNotEmpty) caseModel.clientName!,
    ].join(' • ');

    return GestureDetector(
      onTap: onSelect,
      behavior: HitTestBehavior.opaque,
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        padding: const EdgeInsets.fromLTRB(14, 12, 6, 12),
        decoration: BoxDecoration(
          color: palette.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: isSelected ? theme.colorScheme.onSurface : palette.borderSoft,
          ),
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      if (isSelected)
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: Icon(CupertinoIcons.checkmark_circle_fill,
                              size: 16, color: theme.colorScheme.onSurface),
                        ),
                      Flexible(
                        child: Text(
                          caseModel.displayName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                              fontSize: 16, fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                  if (subtitle.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Text(
                        subtitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13, color: palette.textMuted),
                      ),
                    ),
                ],
              ),
            ),
            CupertinoButton(
              padding: const EdgeInsets.all(10),
              onPressed: onDetail,
              child: Icon(CupertinoIcons.info_circle,
                  size: 22, color: palette.textMuted),
            ),
          ],
        ),
      ),
    );
  }
}

/// Full-screen create-case form (pushed as a fullscreenDialog).
class _CreateCaseScreen extends ConsumerStatefulWidget {
  const _CreateCaseScreen();

  @override
  ConsumerState<_CreateCaseScreen> createState() => _CreateCaseScreenState();
}

class _CreateCaseScreenState extends ConsumerState<_CreateCaseScreen> {
  final _nameController = TextEditingController();
  final _clientController = TextEditingController();
  final _descriptionController = TextEditingController();
  String _caseType = kCaseTypes.first;
  bool _saving = false;

  @override
  void dispose() {
    _nameController.dispose();
    _clientController.dispose();
    _descriptionController.dispose();
    super.dispose();
  }

  bool get _canSave => _nameController.text.trim().isNotEmpty && !_saving;

  Future<void> _save() async {
    if (!_canSave) return;
    setState(() => _saving = true);
    try {
      await ref.read(caseListNotifierProvider.notifier).createCase(
            name: _nameController.text.trim(),
            caseType: _caseType,
            clientName: _clientController.text.trim().isEmpty
                ? null
                : _clientController.text.trim(),
            description: _descriptionController.text.trim().isEmpty
                ? null
                : _descriptionController.text.trim(),
          );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() => _saving = false);
        ToastOverlay.show(context, message: 'Could not create case', isError: true);
      }
    }
  }

  void _pickCaseType() {
    showCupertinoModalPopup(
      context: context,
      builder: (popupContext) => CupertinoActionSheet(
        title: const Text('Case type'),
        actions: kCaseTypes
            .map((t) => CupertinoActionSheetAction(
                  onPressed: () {
                    setState(() => _caseType = t);
                    Navigator.of(popupContext).pop();
                  },
                  child: Text(t),
                ))
            .toList(),
        cancelButton: CupertinoActionSheetAction(
          onPressed: () => Navigator.of(popupContext).pop(),
          child: const Text('Cancel'),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = LisaPalette.of(context);
    return CupertinoPageScaffold(
      backgroundColor: palette.bg,
      navigationBar: CupertinoNavigationBar(
        middle: const Text('New Case'),
        trailing: _saving
            ? const CupertinoActivityIndicator()
            : CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: _canSave ? _save : null,
                child: const Text('Create'),
              ),
      ),
      child: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            CupertinoTextField(
              controller: _nameController,
              placeholder: 'Case name (required)',
              onChanged: (_) => setState(() {}),
              padding: const EdgeInsets.all(12),
            ),
            const SizedBox(height: 12),
            GestureDetector(
              onTap: _pickCaseType,
              behavior: HitTestBehavior.opaque,
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: palette.surface,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: palette.borderSoft),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(_caseType),
                    Icon(CupertinoIcons.chevron_down,
                        size: 14, color: palette.textMuted),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            CupertinoTextField(
              controller: _clientController,
              placeholder: 'Client name (optional)',
              padding: const EdgeInsets.all(12),
            ),
            const SizedBox(height: 12),
            CupertinoTextField(
              controller: _descriptionController,
              placeholder: 'Description (optional)',
              maxLines: 4,
              padding: const EdgeInsets.all(12),
            ),
          ],
        ),
      ),
    );
  }
}
```

- [ ] **Step 2: Create the placeholder detail screen (replaced in Task 10)**

Create `lib/features/cases/screens/case_detail_screen.dart`:

```dart
import 'package:flutter/cupertino.dart';

/// Placeholder — fully implemented in the case-detail task.
class CaseDetailScreen extends StatelessWidget {
  final String caseId;
  const CaseDetailScreen({super.key, required this.caseId});

  @override
  Widget build(BuildContext context) {
    return const CupertinoPageScaffold(
      navigationBar: CupertinoNavigationBar(middle: Text('Case')),
      child: Center(child: CupertinoActivityIndicator()),
    );
  }
}
```

- [ ] **Step 3: Wire the router**

In `lib/core/router/app_router.dart`:
- Add imports:

```dart
import '../../features/cases/screens/cases_screen.dart';
import '../../features/cases/screens/case_detail_screen.dart';
```

- In the unauthenticated redirect condition, extend the location check:

```dart
      if (!isAuthenticated &&
          (location == '/home' ||
              location.startsWith('/chat/') ||
              location.startsWith('/cases'))) {
        return '/';
      }
```

- Add to `routes:` (after the `/chat/:chatId` route):

```dart
      GoRoute(
        path: '/cases',
        name: 'cases',
        builder: (context, state) => const CasesScreen(),
      ),
      GoRoute(
        path: '/cases/:caseId',
        name: 'case-detail',
        builder: (context, state) =>
            CaseDetailScreen(caseId: state.pathParameters['caseId']!),
      ),
```

- [ ] **Step 4: Replace the chat nav-bar action sheet**

In `lib/features/chat/screens/chat_screen.dart`, replace the entire `_showCaseSelector()` method (starts at ~line 98 with `void _showCaseSelector() async {`, ends where the `showCupertinoModalPopup(...)` call closes) with:

```dart
  void _showCaseSelector() {
    HapticFeedback.selectionClick();
    context.push('/cases');
  }
```

Ensure `import 'package:go_router/go_router.dart';` is present at the top (it likely already is — verify). Run `flutter analyze` and delete any imports/helpers the removal orphaned (e.g. the create-case dialog helper if it was only reachable from the old sheet — keep anything still referenced elsewhere).

- [ ] **Step 5: Write a smoke widget test**

Create `test/features/cases/screens/cases_screen_test.dart`:

```dart
import 'package:flutter/cupertino.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:councilgpt/features/cases/models/case_model.dart';
import 'package:councilgpt/features/cases/providers/case_provider.dart';
import 'package:councilgpt/features/cases/screens/cases_screen.dart';
import 'package:councilgpt/features/cases/services/case_service.dart';

class _FakeCaseService extends CaseService {
  @override
  Future<List<CaseModel>> listCases() async => [
        CaseModel(id: 'a', name: 'Open Matter', caseType: 'Tax Law', status: 'Open'),
        CaseModel(id: 'b', name: 'Old Matter', caseType: 'Other', status: 'Closed'),
      ];
}

void main() {
  testWidgets('groups open and non-open cases', (tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(
      ProviderScope(
        overrides: [caseServiceProvider.overrideWithValue(_FakeCaseService())],
        child: const CupertinoApp(home: CasesScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Open Matter'), findsOneWidget);
    expect(find.text('Old Matter'), findsOneWidget);
    expect(find.text('OPEN'), findsOneWidget);
    expect(find.text('CLOSED / ON HOLD / PENDING'), findsOneWidget);
  });
}
```

Note: `CasesScreen` uses `LisaPalette.of(context)` and `Theme.of(context)`; if the bare `CupertinoApp` fails to provide them, wrap the home in the same theme scaffolding the existing widget tests use (check `test/features/chat/widgets/empty_chat_state_test.dart` for the established pattern and copy its harness).

- [ ] **Step 6: Run tests**

Run: `flutter test test/features/cases/ && flutter analyze`
Expected: PASS, analyzer clean.

- [ ] **Step 7: Commit**

```bash
git add lib/features/cases/screens/ lib/core/router/app_router.dart lib/features/chat/screens/chat_screen.dart test/features/cases/screens/
git commit -m "feat(cases): full-screen cases list with create flow, replacing the selector sheet"
```

---

### Task 10: mobile — CaseDetailScreen (edit, members, delete)

**Files:**
- Rewrite: `lib/features/cases/screens/case_detail_screen.dart` (replaces the Task 9 placeholder)

**Interfaces:**
- Consumes: `CaseService.getCaseDetails/updateCase/deleteCase/searchMembers/addMember/updateMemberRole/removeMember` (Task 7 signatures), `caseServiceProvider`, `caseListNotifierProvider.notifier.refresh()/handleCaseRemoved()` (Task 8), `CasePermissions.forRole`, `kCaseTypes`, `kCaseStatusOptions`, `kAssignableRoles`, `CaseMember`, `UserSearchResult` (Task 6), `ApiException`/`AuthenticationException` from `core/network/api_client.dart`.
- Produces: the `/cases/:caseId` screen. No downstream consumers.

- [ ] **Step 1: Implement the screen**

Replace `lib/features/cases/screens/case_detail_screen.dart` entirely with:

```dart
import 'dart:convert';
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart' show Theme;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/design/tokens.dart';
import '../../../core/network/api_client.dart';
import '../../../shared/widgets/toast_overlay.dart';
import '../models/case_constants.dart';
import '../models/case_member.dart';
import '../models/case_model.dart';
import '../models/case_permissions.dart';
import '../providers/case_provider.dart';

/// Case detail: view/edit fields, manage members, delete (permission gated).
class CaseDetailScreen extends ConsumerStatefulWidget {
  final String caseId;
  const CaseDetailScreen({super.key, required this.caseId});

  @override
  ConsumerState<CaseDetailScreen> createState() => _CaseDetailScreenState();
}

class _CaseDetailScreenState extends ConsumerState<CaseDetailScreen> {
  CaseModel? _detail;
  String? _error;
  bool _editing = false;
  bool _saving = false;

  late final TextEditingController _name = TextEditingController();
  late final TextEditingController _clientName = TextEditingController();
  late final TextEditingController _clientEmail = TextEditingController();
  late final TextEditingController _description = TextEditingController();
  late final TextEditingController _notes = TextEditingController();
  late final TextEditingController _memberEmail = TextEditingController();
  String _caseType = kCaseTypes.first;
  String _status = kCaseStatusOptions.first;
  List<UserSearchResult> _searchResults = [];
  bool _searching = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in [_name, _clientName, _clientEmail, _description, _notes, _memberEmail]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final detail =
          await ref.read(caseServiceProvider).getCaseDetails(widget.caseId);
      if (!mounted) return;
      setState(() {
        _detail = detail;
        _error = null;
        _name.text = detail.name;
        _clientName.text = detail.clientName ?? '';
        _clientEmail.text = detail.clientEmail ?? '';
        _description.text = detail.description ?? '';
        _notes.text = detail.notes ?? '';
        _caseType = kCaseTypes.contains(detail.caseType) ? detail.caseType : 'Other';
        _status = kCaseStatusOptions.contains(detail.status) ? detail.status : 'Open';
      });
    } catch (e) {
      if (mounted) setState(() => _error = _messageFrom(e));
    }
  }

  /// Pull the server's { error } message out of an ApiException body.
  String _messageFrom(Object e) {
    if (e is ApiException) {
      try {
        final decoded = jsonDecode(e.message);
        if (decoded is Map && decoded['error'] is String) {
          return decoded['error'] as String;
        }
      } catch (_) {}
      if (e.statusCode == 403) return "You don't have permission to do that.";
    }
    return 'Something went wrong. Please try again.';
  }

  void _toast(String message, {bool isError = false}) {
    if (mounted) ToastOverlay.show(context, message: message, isError: isError);
  }

  Future<void> _save() async {
    final detail = _detail;
    if (detail == null || _saving) return;
    final fields = <String, dynamic>{};
    if (_name.text.trim() != detail.name) fields['name'] = _name.text.trim();
    if (_caseType != detail.caseType) fields['caseType'] = _caseType;
    if (_status != detail.status) fields['status'] = _status;
    if (_clientName.text.trim() != (detail.clientName ?? '')) {
      fields['clientName'] = _clientName.text.trim();
    }
    if (_clientEmail.text.trim() != (detail.clientEmail ?? '')) {
      fields['clientEmail'] = _clientEmail.text.trim();
    }
    if (_description.text.trim() != (detail.description ?? '')) {
      fields['description'] = _description.text.trim();
    }
    if (_notes.text.trim() != (detail.notes ?? '')) {
      fields['notes'] = _notes.text.trim();
    }
    if (fields.isEmpty) {
      setState(() => _editing = false);
      return;
    }
    if (fields.containsKey('name') && (fields['name'] as String).isEmpty) {
      _toast('Case name cannot be empty', isError: true);
      return;
    }
    setState(() => _saving = true);
    try {
      await ref.read(caseServiceProvider).updateCase(widget.caseId, fields);
      await ref.read(caseListNotifierProvider.notifier).refresh();
      await _load();
      if (mounted) setState(() { _editing = false; _saving = false; });
      _toast('Case updated');
    } on AuthenticationException {
      rethrow;
    } catch (e) {
      if (mounted) setState(() => _saving = false);
      _toast(_messageFrom(e), isError: true);
    }
  }

  Future<void> _delete() async {
    final confirmed = await showCupertinoDialog<bool>(
      context: context,
      builder: (dialogContext) => CupertinoAlertDialog(
        title: const Text('Delete case?'),
        content: const Text(
            'This permanently deletes the case and cannot be undone.'),
        actions: [
          CupertinoDialogAction(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancel'),
          ),
          CupertinoDialogAction(
            isDestructiveAction: true,
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await ref.read(caseServiceProvider).deleteCase(widget.caseId);
      await ref
          .read(caseListNotifierProvider.notifier)
          .handleCaseRemoved(widget.caseId);
      if (mounted) context.pop();
    } catch (e) {
      _toast(_messageFrom(e), isError: true);
    }
  }

  Future<void> _searchMember() async {
    final email = _memberEmail.text.trim();
    if (email.isEmpty || _searching) return;
    setState(() => _searching = true);
    try {
      final results =
          await ref.read(caseServiceProvider).searchMembers(widget.caseId, email);
      if (mounted) {
        setState(() => _searchResults = results);
        if (results.isEmpty) {
          _toast('No addable user found for that email', isError: true);
        }
      }
    } catch (e) {
      _toast(_messageFrom(e), isError: true);
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  Future<void> _addMember(UserSearchResult user) async {
    final perms = CasePermissions.forRole(_detail?.membershipRole);
    final role = await _pickRole(includeAdmin: perms.canGrantAdmin);
    if (role == null) return;
    try {
      await ref.read(caseServiceProvider).addMember(widget.caseId, user.id, role);
      _memberEmail.clear();
      setState(() => _searchResults = []);
      await _load();
      _toast('Collaborator added');
    } catch (e) {
      _toast(_messageFrom(e), isError: true);
    }
  }

  Future<String?> _pickRole({required bool includeAdmin}) {
    final roles = includeAdmin
        ? kAssignableRoles
        : kAssignableRoles.where((r) => r != 'admin').toList();
    return showCupertinoModalPopup<String>(
      context: context,
      builder: (popupContext) => CupertinoActionSheet(
        title: const Text('Access level'),
        actions: roles
            .map((r) => CupertinoActionSheetAction(
                  onPressed: () => Navigator.of(popupContext).pop(r),
                  child: Text(r),
                ))
            .toList(),
        cancelButton: CupertinoActionSheetAction(
          onPressed: () => Navigator.of(popupContext).pop(),
          child: const Text('Cancel'),
        ),
      ),
    );
  }

  Future<void> _memberActions(CaseMember member) async {
    final perms = CasePermissions.forRole(_detail?.membershipRole);
    // Touching an existing admin (change or revoke) is owner-only server side.
    if (member.role == 'admin' && !perms.canGrantAdmin) {
      _toast('Only the case owner can change an admin', isError: true);
      return;
    }
    final action = await showCupertinoModalPopup<String>(
      context: context,
      builder: (popupContext) => CupertinoActionSheet(
        title: Text(member.name.isNotEmpty ? member.name : member.email),
        actions: [
          CupertinoActionSheetAction(
            onPressed: () => Navigator.of(popupContext).pop('role'),
            child: const Text('Change role'),
          ),
          CupertinoActionSheetAction(
            isDestructiveAction: true,
            onPressed: () => Navigator.of(popupContext).pop('remove'),
            child: const Text('Remove access'),
          ),
        ],
        cancelButton: CupertinoActionSheetAction(
          onPressed: () => Navigator.of(popupContext).pop(),
          child: const Text('Cancel'),
        ),
      ),
    );
    try {
      if (action == 'role') {
        final role = await _pickRole(includeAdmin: perms.canGrantAdmin);
        if (role == null) return;
        await ref
            .read(caseServiceProvider)
            .updateMemberRole(widget.caseId, member.id, role);
        await _load();
        _toast('Role updated');
      } else if (action == 'remove') {
        await ref.read(caseServiceProvider).removeMember(widget.caseId, member.id);
        await _load();
        _toast('Access removed');
      }
    } catch (e) {
      _toast(_messageFrom(e), isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = LisaPalette.of(context);
    final detail = _detail;
    final perms = CasePermissions.forRole(detail?.membershipRole);

    return CupertinoPageScaffold(
      backgroundColor: palette.bg,
      navigationBar: CupertinoNavigationBar(
        middle: Text(detail?.displayName ?? 'Case'),
        trailing: detail != null && perms.canEditCase
            ? CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: _saving
                    ? null
                    : () {
                        HapticFeedback.selectionClick();
                        if (_editing) {
                          _save();
                        } else {
                          setState(() => _editing = true);
                        }
                      },
                child: _saving
                    ? const CupertinoActivityIndicator()
                    : Text(_editing ? 'Save' : 'Edit'),
              )
            : null,
      ),
      child: SafeArea(
        child: _error != null
            ? Center(child: Text(_error!, style: TextStyle(color: palette.textMuted)))
            : detail == null
                ? const Center(child: CupertinoActivityIndicator())
                : ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      ..._fieldSection(detail),
                      const SizedBox(height: 24),
                      if ((detail.summary ?? '').isNotEmpty)
                        _readOnlyBlock('Summary', detail.summary!),
                      if ((detail.nextSteps ?? '').isNotEmpty)
                        _readOnlyBlock('Next steps', detail.nextSteps!),
                      const SizedBox(height: 8),
                      _membersSection(detail, perms),
                      if (perms.canDeleteCase) ...[
                        const SizedBox(height: 32),
                        CupertinoButton(
                          color: CupertinoColors.systemRed,
                          onPressed: _delete,
                          child: const Text('Delete case'),
                        ),
                      ],
                      const SizedBox(height: 32),
                    ],
                  ),
      ),
    );
  }

  List<Widget> _fieldSection(CaseModel detail) {
    if (!_editing) {
      return [
        _infoRow('Type', detail.caseType),
        _infoRow('Status', detail.status),
        if ((detail.clientName ?? '').isNotEmpty)
          _infoRow('Client', detail.clientName!),
        if ((detail.clientEmail ?? '').isNotEmpty)
          _infoRow('Client email', detail.clientEmail!),
        if ((detail.lawyerName ?? '').isNotEmpty)
          _infoRow('Owner', detail.lawyerName!),
        if ((detail.description ?? '').isNotEmpty)
          _readOnlyBlock('Description', detail.description!),
        if ((detail.notes ?? '').isNotEmpty)
          _readOnlyBlock('Notes', detail.notes!),
      ];
    }
    return [
      _editField('Name', _name),
      _pickerRow('Type', _caseType, kCaseTypes, (v) => setState(() => _caseType = v)),
      _pickerRow('Status', _status, kCaseStatusOptions, (v) => setState(() => _status = v)),
      _editField('Client', _clientName),
      _editField('Client email', _clientEmail),
      _editField('Description', _description, maxLines: 4),
      _editField('Notes', _notes, maxLines: 4),
    ];
  }

  Widget _infoRow(String label, String value) {
    final palette = LisaPalette.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 110,
            child: Text(label,
                style: TextStyle(fontSize: 14, color: palette.textMuted)),
          ),
          Expanded(child: Text(value, style: const TextStyle(fontSize: 15))),
        ],
      ),
    );
  }

  Widget _readOnlyBlock(String label, String value) {
    final palette = LisaPalette.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label.toUpperCase(),
              style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  letterSpacing: 0.6,
                  color: palette.textMuted)),
          const SizedBox(height: 6),
          Text(value, style: const TextStyle(fontSize: 15, height: 1.4)),
        ],
      ),
    );
  }

  Widget _editField(String label, TextEditingController controller,
      {int maxLines = 1}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: CupertinoTextField(
        controller: controller,
        placeholder: label,
        maxLines: maxLines,
        prefix: Padding(
          padding: const EdgeInsets.only(left: 10),
          child: SizedBox(
            width: 100,
            child: Text(label,
                style: TextStyle(
                    fontSize: 13, color: LisaPalette.of(context).textMuted)),
          ),
        ),
        padding: const EdgeInsets.all(12),
      ),
    );
  }

  Widget _pickerRow(String label, String value, List<String> options,
      ValueChanged<String> onPicked) {
    final palette = LisaPalette.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () async {
          final picked = await showCupertinoModalPopup<String>(
            context: context,
            builder: (popupContext) => CupertinoActionSheet(
              title: Text(label),
              actions: options
                  .map((o) => CupertinoActionSheetAction(
                        onPressed: () => Navigator.of(popupContext).pop(o),
                        child: Text(o),
                      ))
                  .toList(),
              cancelButton: CupertinoActionSheetAction(
                onPressed: () => Navigator.of(popupContext).pop(),
                child: const Text('Cancel'),
              ),
            ),
          );
          if (picked != null) onPicked(picked);
        },
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: palette.surface,
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: palette.borderSoft),
          ),
          child: Row(
            children: [
              SizedBox(
                width: 100,
                child: Text(label,
                    style: TextStyle(fontSize: 13, color: palette.textMuted)),
              ),
              Expanded(child: Text(value)),
              Icon(CupertinoIcons.chevron_down,
                  size: 14, color: palette.textMuted),
            ],
          ),
        ),
      ),
    );
  }

  Widget _membersSection(CaseModel detail, CasePermissions perms) {
    final palette = LisaPalette.of(context);
    final theme = Theme.of(context);
    final members = detail.members ?? const <CaseMember>[];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('MEMBERS',
            style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                letterSpacing: 0.6,
                color: palette.textMuted)),
        const SizedBox(height: 8),
        // The owner is not in the memberships table — render from lawyer info.
        _memberRow(
          name: detail.lawyerName ?? 'Owner',
          email: '',
          role: 'owner',
          onTap: null,
        ),
        ...members.map((m) => _memberRow(
              name: m.name,
              email: m.email,
              role: m.role,
              onTap: perms.canManageCollaborators ? () => _memberActions(m) : null,
            )),
        if (perms.canManageCollaborators) ...[
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: CupertinoTextField(
                  controller: _memberEmail,
                  placeholder: 'Add by email',
                  keyboardType: TextInputType.emailAddress,
                  autocorrect: false,
                  padding: const EdgeInsets.all(10),
                  onSubmitted: (_) => _searchMember(),
                ),
              ),
              const SizedBox(width: 8),
              CupertinoButton(
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                color: theme.colorScheme.onSurface,
                onPressed: _searching ? null : _searchMember,
                child: _searching
                    ? const CupertinoActivityIndicator()
                    : Icon(CupertinoIcons.search, size: 18, color: palette.bg),
              ),
            ],
          ),
          ..._searchResults.map((u) => GestureDetector(
                onTap: () => _addMember(u),
                behavior: HitTestBehavior.opaque,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    children: [
                      Expanded(
                          child: Text('${u.name}  ·  ${u.email}',
                              maxLines: 1, overflow: TextOverflow.ellipsis)),
                      Icon(CupertinoIcons.person_add,
                          size: 18, color: theme.colorScheme.onSurface),
                    ],
                  ),
                ),
              )),
        ],
      ],
    );
  }

  Widget _memberRow({
    required String name,
    required String email,
    required String role,
    VoidCallback? onTap,
  }) {
    final palette = LisaPalette.of(context);
    return GestureDetector(
      onTap: onTap,
      behavior: HitTestBehavior.opaque,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 7),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(name.isNotEmpty ? name : email,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 15)),
                  if (email.isNotEmpty)
                    Text(email,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style:
                            TextStyle(fontSize: 12, color: palette.textMuted)),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(LisaRadii.pill),
                border: Border.all(color: palette.borderSoft),
              ),
              child: Text(role,
                  style: TextStyle(fontSize: 12, color: palette.textMuted)),
            ),
            if (onTap != null)
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: Icon(CupertinoIcons.ellipsis,
                    size: 16, color: palette.textMuted),
              ),
          ],
        ),
      ),
    );
  }
}
```

- [ ] **Step 2: Verify**

Run: `flutter analyze && flutter test test/features/cases/`
Expected: analyzer clean (if `LisaRadii.pill` or palette member names differ, check `lib/core/design/tokens.dart` and use the actual names — `chat_input.dart` uses `LisaRadii.pill`, `palette.bg`, `palette.surface`, `palette.borderSoft`, `palette.textMuted`, `palette.textPrimary`, so these exist), tests still PASS.

- [ ] **Step 3: Commit**

```bash
git add lib/features/cases/screens/case_detail_screen.dart
git commit -m "feat(cases): case detail screen with editing, members, and delete"
```

---

### Task 11: mobile — RefineService

**Files:**
- Create: `lib/features/chat/services/refine_service.dart`
- Test: `test/features/chat/services/refine_service_test.dart`

**Interfaces:**
- Consumes: `ApiClient`, `AppConfig.mobileAiApiBaseUrl` (Task 6), backend route from Task 3.
- Produces: `RefineService({ApiClient? apiClient})` with `refine(String text) → Future<String>`. Task 12 consumes it.

- [ ] **Step 1: Write the failing test**

Create `test/features/chat/services/refine_service_test.dart`:

```dart
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:councilgpt/core/network/api_client.dart';
import 'package:councilgpt/features/chat/services/refine_service.dart';

void main() {
  test('refine posts the text and returns enhancedText', () async {
    final service = RefineService(
      apiClient: ApiClient(
        httpClient: MockClient((req) async {
          expect(req.url.path, '/api/mobile/ai/refine');
          expect(req.headers['Authorization'], 'Bearer tok');
          expect(jsonDecode(req.body), {'text': 'draft a lease'});
          return http.Response(jsonEncode({'enhancedText': 'Draft a residential lease agreement.'}), 200);
        }),
        tokenProvider: () => 'tok',
      ),
    );
    expect(await service.refine('draft a lease'), 'Draft a residential lease agreement.');
  });

  test('refine surfaces server errors as ApiException', () async {
    final service = RefineService(
      apiClient: ApiClient(
        httpClient: MockClient((req) async => http.Response('{"error":"boom"}', 500)),
        tokenProvider: () => 'tok',
      ),
    );
    expect(() => service.refine('x'), throwsA(isA<ApiException>()));
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `flutter test test/features/chat/services/refine_service_test.dart`
Expected: FAIL — `refine_service.dart` does not exist.

- [ ] **Step 3: Implement**

Create `lib/features/chat/services/refine_service.dart`:

```dart
import 'dart:convert';
import '../../../core/config/app_config.dart';
import '../../../core/network/api_client.dart';

/// "Improve message" — rewrites drafted composer text via the backend LLM.
class RefineService {
  final ApiClient _api;

  RefineService({ApiClient? apiClient}) : _api = apiClient ?? ApiClient();

  /// POST /api/mobile/ai/refine → the improved text.
  Future<String> refine(String text) async {
    final res = _api.check(await _api.post(
      Uri.parse('${AppConfig.mobileAiApiBaseUrl}/refine'),
      body: {'text': text},
    ));
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    return data['enhancedText'] as String? ?? text;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `flutter test test/features/chat/services/refine_service_test.dart`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/features/chat/services/refine_service.dart test/features/chat/services/refine_service_test.dart
git commit -m "feat(chat): refine service for improve-message"
```

---

### Task 12: mobile — Improve button in the composer

**Files:**
- Modify: `lib/features/chat/widgets/chat_input.dart`
- Test: `test/features/chat/widgets/chat_input_improve_test.dart`

**Interfaces:**
- Consumes: `RefineService` (Task 11).
- Produces: `ChatInput` gains an optional `refineService` constructor param (used for test injection). Visible behavior: a sparkles button appears in the action row when the field has text; tapping it replaces the text with the refined version.

- [ ] **Step 1: Write the failing widget test**

Create `test/features/chat/widgets/chat_input_improve_test.dart`:

```dart
import 'package:flutter/cupertino.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:councilgpt/features/chat/services/refine_service.dart';
import 'package:councilgpt/features/chat/widgets/chat_input.dart';

class _FakeRefineService extends RefineService {
  int calls = 0;
  @override
  Future<String> refine(String text) async {
    calls++;
    return 'IMPROVED: $text';
  }
}

void main() {
  testWidgets('improve button appears with text and replaces it on tap',
      (tester) async {
    final fake = _FakeRefineService();
    await tester.pumpWidget(CupertinoApp(
      home: CupertinoPageScaffold(
        child: ChatInput(onSendMessage: (_, __) {}, refineService: fake),
      ),
    ));

    // No text -> no improve button.
    expect(find.byIcon(CupertinoIcons.sparkles), findsNothing);

    await tester.enterText(find.byType(CupertinoTextField), 'draft a lease');
    await tester.pump();
    expect(find.byIcon(CupertinoIcons.sparkles), findsOneWidget);

    await tester.tap(find.byIcon(CupertinoIcons.sparkles));
    await tester.pumpAndSettle();

    expect(fake.calls, 1);
    expect(find.text('IMPROVED: draft a lease'), findsOneWidget);
  });
}
```

Note: like the cases-screen test, if `ChatInput` needs the app theme harness (`LisaPalette`/Material `Theme`), copy the wrapper used by `test/features/chat/widgets/empty_chat_state_test.dart`.

- [ ] **Step 2: Run test to verify it fails**

Run: `flutter test test/features/chat/widgets/chat_input_improve_test.dart`
Expected: FAIL — no `refineService` parameter on `ChatInput`.

- [ ] **Step 3: Implement**

In `lib/features/chat/widgets/chat_input.dart`:

a) Add imports:

```dart
import '../services/refine_service.dart';
```

b) Add to the `ChatInput` widget (with the other fields + constructor params):

```dart
  final RefineService? refineService;
```
```dart
    this.refineService,
```

c) Add to `ChatInputState` (near the other fields):

```dart
  late final RefineService _refineService =
      widget.refineService ?? RefineService();
  bool _isImproving = false;
```

d) Extend `_canSend` so a send can't race an in-flight improve:

```dart
  bool get _canSend =>
      (_hasText || _attachments.isNotEmpty) &&
      !widget.isLoading &&
      !widget.isStreaming &&
      !_isImproving;
```

e) Add the handler (after `_handleSend`):

```dart
  Future<void> _handleImprove() async {
    final original = _controller.text;
    if (original.trim().isEmpty || _isImproving) return;
    setState(() => _isImproving = true);
    try {
      final improved = await _refineService.refine(original);
      if (!mounted) return;
      setText(improved);
      HapticFeedback.lightImpact();
    } catch (_) {
      if (mounted) {
        ToastOverlay.show(context,
            message: 'Could not improve message', isError: true);
      }
    } finally {
      if (mounted) setState(() => _isImproving = false);
    }
  }
```

f) In the action row, directly after `const Spacer(),` (line ~411), insert the improve button:

```dart
                        // Improve (sparkles) — only when there is text to improve
                        if (_hasText && !isDisabled)
                          GestureDetector(
                            onTap: _isImproving ? null : _handleImprove,
                            behavior: HitTestBehavior.opaque,
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 8, vertical: 8),
                              child: _isImproving
                                  ? const CupertinoActivityIndicator(radius: 9)
                                  : Icon(
                                      CupertinoIcons.sparkles,
                                      size: 20,
                                      color: theme.colorScheme.onSurfaceVariant,
                                    ),
                            ),
                          ),
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `flutter test test/features/chat/ && flutter analyze`
Expected: PASS, analyzer clean.

- [ ] **Step 5: Commit**

```bash
git add lib/features/chat/widgets/chat_input.dart test/features/chat/widgets/chat_input_improve_test.dart
git commit -m "feat(chat): improve-message sparkles button in the composer"
```

---

### Task 13: mobile — voice deps, permissions, and the realtime event codec

**Files:**
- Modify: `pubspec.yaml`, `ios/Runner/Info.plist`, `android/app/src/main/AndroidManifest.xml`
- Create: `lib/features/chat/models/realtime_event.dart`
- Test: `test/features/chat/models/realtime_event_test.dart`

**Interfaces:**
- Produces (Task 14 consumes): consts `kRealtimeSampleRate = 24000`, `kMaxRecordingSeconds = 300`, `kRealtimeWsUrl`; `buildSessionUpdate() → Map<String, dynamic>`; `sealed class RealtimeEvent` with `TranscriptDelta(delta)`, `TranscriptCompleted(transcript)`, `RealtimeErrorEvent(message)`; `decodeRealtimeEvent(String raw) → RealtimeEvent?`; `joinTranscript(String previous, String next) → String`.
- These mirror `lisa/lib/voice/realtime-config.ts` and the event handling in `lisa/hooks/use-live-transcription.ts` — the tests pin the shared values so drift is caught.

- [ ] **Step 1: Add dependencies and platform permissions**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/mobile
flutter pub add record web_socket_channel
```

In `ios/Runner/Info.plist`, inside the top-level `<dict>`, add:

```xml
	<key>NSMicrophoneUsageDescription</key>
	<string>LISA uses the microphone so you can dictate messages instead of typing.</string>
```

In `android/app/src/main/AndroidManifest.xml`, next to the existing `<uses-permission>` entries (add above `<application>` if there are none), add:

```xml
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
```

- [ ] **Step 2: Write the failing test**

Create `test/features/chat/models/realtime_event_test.dart`:

```dart
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:councilgpt/features/chat/models/realtime_event.dart';

void main() {
  test('session update mirrors the web realtime-config values', () {
    final update = buildSessionUpdate();
    expect(update['type'], 'session.update');
    final input = update['session']['audio']['input'] as Map<String, dynamic>;
    expect(input['format'], {'type': 'audio/pcm', 'rate': 24000});
    expect(input['transcription'], {
      'model': 'gpt-live-transcribe',
      'languages': ['te', 'en'],
      'delay': 'low',
    });
    expect(input.containsKey('turn_detection'), isTrue);
    expect(input['turn_detection'], isNull);
    expect(kMaxRecordingSeconds, 300);
    expect(kRealtimeWsUrl, 'wss://api.openai.com/v1/realtime?intent=transcription');
  });

  test('decodes delta events', () {
    final event = decodeRealtimeEvent(jsonEncode({
      'type': 'conversation.item.input_audio_transcription.delta',
      'delta': 'hel',
    }));
    expect(event, isA<TranscriptDelta>());
    expect((event as TranscriptDelta).delta, 'hel');
  });

  test('decodes completed events', () {
    final event = decodeRealtimeEvent(jsonEncode({
      'type': 'conversation.item.input_audio_transcription.completed',
      'transcript': 'hello there',
    }));
    expect((event as TranscriptCompleted).transcript, 'hello there');
  });

  test('decodes error events and tolerates garbage', () {
    final event = decodeRealtimeEvent(jsonEncode({
      'type': 'error',
      'error': {'message': 'session expired'},
    }));
    expect((event as RealtimeErrorEvent).message, 'session expired');
    expect(decodeRealtimeEvent('not json'), isNull);
    expect(decodeRealtimeEvent('{"type":"other.event"}'), isNull);
  });

  test('joinTranscript joins with a single space and trims', () {
    expect(joinTranscript('', 'hello'), 'hello');
    expect(joinTranscript('hello', ''), 'hello');
    expect(joinTranscript('hello ', ' world'), 'hello world');
  });
}
```

- [ ] **Step 3: Run test to verify it fails**

Run: `flutter test test/features/chat/models/realtime_event_test.dart`
Expected: FAIL — file missing.

- [ ] **Step 4: Implement**

Create `lib/features/chat/models/realtime_event.dart`:

```dart
import 'dart:convert';

/// Mirrors lisa/lib/voice/realtime-config.ts — keep the values in lockstep.
const int kRealtimeSampleRate = 24000;
const int kMaxRecordingSeconds = 300;
const String kRealtimeWsUrl =
    'wss://api.openai.com/v1/realtime?intent=transcription';

/// The `session.update` message sent right after the socket opens.
Map<String, dynamic> buildSessionUpdate() => {
      'type': 'session.update',
      'session': {
        'type': 'transcription',
        'audio': {
          'input': {
            'format': {'type': 'audio/pcm', 'rate': kRealtimeSampleRate},
            'transcription': {
              'model': 'gpt-live-transcribe',
              'languages': ['te', 'en'],
              'delay': 'low',
            },
            // Must be null: gpt-live-transcribe rejects any turn_detection
            // config — it segments internally.
            'turn_detection': null,
          },
        },
      },
    };

sealed class RealtimeEvent {}

class TranscriptDelta extends RealtimeEvent {
  final String delta;
  TranscriptDelta(this.delta);
}

class TranscriptCompleted extends RealtimeEvent {
  final String transcript;
  TranscriptCompleted(this.transcript);
}

class RealtimeErrorEvent extends RealtimeEvent {
  final String message;
  RealtimeErrorEvent(this.message);
}

/// Decode one WebSocket text frame into a typed event (null = ignore).
/// Pure and top-level so it is trivially testable, like decodeRunEventStream.
RealtimeEvent? decodeRealtimeEvent(String raw) {
  dynamic msg;
  try {
    msg = jsonDecode(raw);
  } catch (_) {
    return null;
  }
  if (msg is! Map<String, dynamic>) return null;
  switch (msg['type']) {
    case 'conversation.item.input_audio_transcription.delta':
      return TranscriptDelta(msg['delta'] as String? ?? '');
    case 'conversation.item.input_audio_transcription.completed':
      return TranscriptCompleted(msg['transcript'] as String? ?? '');
    case 'error':
      final error = msg['error'];
      return RealtimeErrorEvent(
        error is Map && error['message'] is String
            ? error['message'] as String
            : 'Voice input failed.',
      );
    default:
      return null;
  }
}

/// Join finalized utterances into one sentence-ish string.
String joinTranscript(String previous, String next) {
  final a = previous.trim();
  final b = next.trim();
  if (a.isEmpty) return b;
  if (b.isEmpty) return a;
  return '$a $b';
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `flutter test test/features/chat/models/realtime_event_test.dart && flutter analyze`
Expected: PASS, analyzer clean.

- [ ] **Step 6: Commit**

```bash
git add pubspec.yaml pubspec.lock ios/Runner/Info.plist android/app/src/main/AndroidManifest.xml \
  lib/features/chat/models/realtime_event.dart test/features/chat/models/realtime_event_test.dart
git commit -m "feat(voice): realtime event codec, session config, deps, and mic permissions"
```

---

### Task 14: mobile — RealtimeTranscriptionSession

**Files:**
- Create: `lib/features/chat/services/realtime_transcription_service.dart`

**Interfaces:**
- Consumes: Task 13 codec/consts; `ApiClient`; `AppConfig.mobileAiApiBaseUrl`; `record` (`AudioRecorder`, `RecordConfig`, `AudioEncoder.pcm16bits`); `web_socket_channel` (`WebSocketChannel`).
- Produces (Task 15 consumes): `VoiceUnavailableException{message}`; `VoiceSessionState{finalText, partialText, amplitude, seconds, error}`; `RealtimeTranscriptionSession` with `static Future<RealtimeTranscriptionSession> start({ApiClient? apiClient})` (throws `VoiceUnavailableException`), `Stream<VoiceSessionState> get states`, `VoiceSessionState get current`, `Future<String> stop()` (returns the transcript), `Future<void> cancel()`.

- [ ] **Step 1: Implement**

Create `lib/features/chat/services/realtime_transcription_service.dart`:

```dart
import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:record/record.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import '../../../core/config/app_config.dart';
import '../../../core/network/api_client.dart';
import '../models/realtime_event.dart';

/// Thrown when a voice session cannot start (no permission, no capability,
/// backend/connection failure). `message` is safe to show the user.
class VoiceUnavailableException implements Exception {
  final String message;
  VoiceUnavailableException(this.message);
  @override
  String toString() => message;
}

class VoiceSessionState {
  /// Utterances the model has finalized — safe to commit to the composer.
  final String finalText;

  /// The in-flight utterance, still changing.
  final String partialText;

  /// Smoothed 0..1 mic level for the waveform.
  final double amplitude;
  final int seconds;
  final String? error;

  const VoiceSessionState({
    this.finalText = '',
    this.partialText = '',
    this.amplitude = 0,
    this.seconds = 0,
    this.error,
  });

  VoiceSessionState copyWith({
    String? finalText,
    String? partialText,
    double? amplitude,
    int? seconds,
    String? error,
  }) =>
      VoiceSessionState(
        finalText: finalText ?? this.finalText,
        partialText: partialText ?? this.partialText,
        amplitude: amplitude ?? this.amplitude,
        seconds: seconds ?? this.seconds,
        error: error ?? this.error,
      );
}

/// One live voice-dictation session: ephemeral token → WebSocket to OpenAI
/// Realtime → mic PCM16 stream up, transcript events down. Mirrors the web
/// client in lisa/hooks/use-live-transcription.ts.
class RealtimeTranscriptionSession {
  final WebSocketChannel _channel;
  final AudioRecorder _recorder;
  final _states = StreamController<VoiceSessionState>.broadcast();
  StreamSubscription<Uint8List>? _audioSub;
  StreamSubscription<dynamic>? _socketSub;
  Timer? _timer;
  VoiceSessionState _state = const VoiceSessionState();
  bool _stopped = false;
  bool _tornDown = false;

  RealtimeTranscriptionSession._(this._channel, this._recorder);

  Stream<VoiceSessionState> get states => _states.stream;
  VoiceSessionState get current => _state;

  static Future<RealtimeTranscriptionSession> start({ApiClient? apiClient}) async {
    // Mic permission first — no point minting a metered token without it.
    final recorder = AudioRecorder();
    if (!await recorder.hasPermission()) {
      await recorder.dispose();
      throw VoiceUnavailableException(
          'Microphone access is required. Enable it in Settings.');
    }

    final api = apiClient ?? ApiClient();
    final res = await api
        .post(Uri.parse('${AppConfig.mobileAiApiBaseUrl}/realtime-token'));
    if (res.statusCode == 403) {
      await recorder.dispose();
      throw VoiceUnavailableException(
          "Voice input isn't enabled for your account.");
    }
    if (res.statusCode >= 400) {
      await recorder.dispose();
      throw VoiceUnavailableException('Could not start voice input.');
    }
    final token =
        (jsonDecode(res.body) as Map<String, dynamic>)['value'] as String?;
    if (token == null || token.isEmpty) {
      await recorder.dispose();
      throw VoiceUnavailableException('Could not start voice input.');
    }

    // The token rides as a subprotocol — same trick as the web client.
    final channel = WebSocketChannel.connect(
      Uri.parse(kRealtimeWsUrl),
      protocols: ['realtime', 'openai-insecure-api-key.$token'],
    );
    try {
      await channel.ready;
    } catch (_) {
      await recorder.dispose();
      throw VoiceUnavailableException(
          'Could not connect to the transcription service.');
    }
    channel.sink.add(jsonEncode(buildSessionUpdate()));

    final session = RealtimeTranscriptionSession._(channel, recorder);
    await session._begin();
    return session;
  }

  Future<void> _begin() async {
    _socketSub = _channel.stream.listen(
      _onSocketMessage,
      onError: (_) => _fail('Lost connection to the transcription service.'),
      onDone: () {
        if (!_stopped) _fail('Lost connection to the transcription service.');
      },
    );

    final audio = await _recorder.startStream(const RecordConfig(
      encoder: AudioEncoder.pcm16bits,
      sampleRate: kRealtimeSampleRate,
      numChannels: 1,
    ));
    _audioSub = audio.listen((chunk) {
      _channel.sink.add(jsonEncode({
        'type': 'input_audio_buffer.append',
        'audio': base64Encode(chunk),
      }));
      // Perceptual boost + smoothing, matching the web client.
      final level = math.min(1.0, math.sqrt(_rms(chunk)) * 2.2);
      _emit(_state.copyWith(amplitude: _state.amplitude * 0.6 + level * 0.4));
    });

    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      _emit(_state.copyWith(seconds: _state.seconds + 1));
    });
  }

  static double _rms(Uint8List pcm) {
    final data = ByteData.sublistView(pcm);
    final samples = data.lengthInBytes ~/ 2;
    if (samples == 0) return 0;
    var sum = 0.0;
    for (var i = 0; i < samples; i++) {
      final s = data.getInt16(i * 2, Endian.little) / 32768.0;
      sum += s * s;
    }
    return sum / samples;
  }

  void _onSocketMessage(dynamic raw) {
    if (raw is! String) return;
    switch (decodeRealtimeEvent(raw)) {
      case TranscriptDelta(:final delta):
        _emit(_state.copyWith(partialText: _state.partialText + delta));
      case TranscriptCompleted(:final transcript):
        _emit(_state.copyWith(
          finalText: joinTranscript(_state.finalText, transcript),
          partialText: '',
        ));
      case RealtimeErrorEvent(:final message):
        _fail(message);
      case null:
        break;
    }
  }

  void _emit(VoiceSessionState next) {
    _state = next;
    if (!_states.isClosed) _states.add(next);
  }

  void _fail(String message) {
    if (_stopped) return;
    _stopped = true;
    _emit(_state.copyWith(error: message));
    unawaited(_teardown());
  }

  /// Stop capturing and return everything transcribed so far. Briefly waits
  /// for a trailing `completed` so the last words aren't dropped.
  Future<String> stop() async {
    if (_stopped) return joinTranscript(_state.finalText, _state.partialText);
    _stopped = true;

    // Detach the mic immediately — nothing after ✓ should be billed.
    _timer?.cancel();
    await _audioSub?.cancel();
    try {
      await _recorder.stop();
    } catch (_) {}

    try {
      _channel.sink.add(jsonEncode({'type': 'input_audio_buffer.commit'}));
    } catch (_) {}

    final before = _state.finalText;
    final deadline = DateTime.now().add(const Duration(milliseconds: 1500));
    while (_state.finalText == before && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }

    final text = joinTranscript(_state.finalText, _state.partialText);
    await _teardown();
    return text;
  }

  /// Discard the recording without returning a transcript.
  Future<void> cancel() async {
    _stopped = true;
    await _teardown();
  }

  Future<void> _teardown() async {
    if (_tornDown) return;
    _tornDown = true;
    _timer?.cancel();
    await _audioSub?.cancel();
    try {
      await _recorder.stop();
    } catch (_) {}
    await _recorder.dispose();
    try {
      await _channel.sink.close();
    } catch (_) {}
    await _socketSub?.cancel();
    await _states.close();
  }
}
```

- [ ] **Step 2: Verify it compiles**

Run: `flutter analyze`
Expected: clean. (This class talks to real hardware and a live socket; its pure logic — codec, join, session config — is already covered by Task 13's tests. If the `record` API names differ in the resolved version — e.g. `AudioRecorder` vs `Record` — check `~/.pub-cache` docs via `dart doc` or the package README and adapt; keep PCM16 @ 24 kHz mono streaming.)

- [ ] **Step 3: Commit**

```bash
git add lib/features/chat/services/realtime_transcription_service.dart
git commit -m "feat(voice): realtime transcription session over websocket + mic stream"
```

---

### Task 15: mobile — recording bar UI and composer integration

**Files:**
- Create: `lib/features/chat/widgets/voice_recording_bar.dart`
- Modify: `lib/features/chat/widgets/chat_input.dart`

**Interfaces:**
- Consumes: `RealtimeTranscriptionSession`, `VoiceSessionState`, `VoiceUnavailableException` (Task 14); `kMaxRecordingSeconds`, `joinTranscript` (Task 13).
- Produces: mic button in the composer; while recording, the input container shows `VoiceRecordingBar(state:, onCancel:, onDone:)`. Done appends the transcript to existing text and never auto-sends.

- [ ] **Step 1: Create the recording bar**

Create `lib/features/chat/widgets/voice_recording_bar.dart`:

```dart
import 'package:flutter/cupertino.dart';
import '../../../core/design/tokens.dart';
import '../models/realtime_event.dart';
import '../services/realtime_transcription_service.dart';

/// Replaces the composer's text field while dictating: live waveform,
/// elapsed timer, cancel (discard) and done (commit transcript).
class VoiceRecordingBar extends StatelessWidget {
  final VoiceSessionState state;
  final VoidCallback onCancel;
  final VoidCallback onDone;

  const VoiceRecordingBar({
    super.key,
    required this.state,
    required this.onCancel,
    required this.onDone,
  });

  String get _clock {
    final m = (state.seconds ~/ 60).toString();
    final s = (state.seconds % 60).toString().padLeft(2, '0');
    return '$m:$s';
  }

  @override
  Widget build(BuildContext context) {
    final palette = LisaPalette.of(context);
    final remaining = kMaxRecordingSeconds - state.seconds;
    final preview = joinTranscript(state.finalText, state.partialText);

    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (preview.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  preview,
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 14, color: palette.textMuted),
                ),
              ),
            ),
          Row(
            children: [
              CupertinoButton(
                padding: const EdgeInsets.all(6),
                onPressed: onCancel,
                child: Icon(CupertinoIcons.xmark_circle_fill,
                    size: 30, color: palette.textMuted),
              ),
              Expanded(child: _Waveform(amplitude: state.amplitude)),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: Text(
                  remaining <= 30 ? '$_clock · ${remaining}s left' : _clock,
                  style: TextStyle(
                    fontSize: 13,
                    color: remaining <= 30
                        ? CupertinoColors.systemRed
                        : palette.textMuted,
                  ),
                ),
              ),
              CupertinoButton(
                padding: const EdgeInsets.all(6),
                onPressed: onDone,
                child: const Icon(CupertinoIcons.checkmark_circle_fill,
                    size: 30, color: CupertinoColors.activeGreen),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Waveform extends StatelessWidget {
  final double amplitude;
  const _Waveform({required this.amplitude});

  @override
  Widget build(BuildContext context) {
    final palette = LisaPalette.of(context);
    // A simple symmetric bar field driven by the smoothed amplitude.
    const bars = 24;
    return SizedBox(
      height: 32,
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: List.generate(bars, (i) {
          final center = (bars - 1) / 2;
          final falloff = 1.0 - ((i - center).abs() / center) * 0.7;
          final h = 4.0 + 24.0 * amplitude * falloff;
          return AnimatedContainer(
            duration: const Duration(milliseconds: 90),
            width: 3,
            height: h,
            margin: const EdgeInsets.symmetric(horizontal: 2),
            decoration: BoxDecoration(
              color: palette.textPrimary,
              borderRadius: BorderRadius.circular(2),
            ),
          );
        }),
      ),
    );
  }
}
```

- [ ] **Step 2: Integrate into the composer**

In `lib/features/chat/widgets/chat_input.dart`:

a) Add imports:

```dart
import 'dart:async';
import '../models/realtime_event.dart';
import '../services/realtime_transcription_service.dart';
import 'voice_recording_bar.dart';
```

b) Add state fields to `ChatInputState`:

```dart
  RealtimeTranscriptionSession? _voiceSession;
  VoiceSessionState _voiceState = const VoiceSessionState();
  StreamSubscription<VoiceSessionState>? _voiceSub;
  bool _isStartingVoice = false;
```

c) Add handlers (after `_handleImprove`):

```dart
  Future<void> _startVoice() async {
    if (_voiceSession != null || _isStartingVoice) return;
    HapticFeedback.mediumImpact();
    setState(() => _isStartingVoice = true);
    try {
      final session = await RealtimeTranscriptionSession.start();
      if (!mounted) {
        await session.cancel();
        return;
      }
      _voiceSub = session.states.listen((s) {
        if (!mounted) return;
        setState(() => _voiceState = s);
        if (s.error != null) {
          ToastOverlay.show(context, message: s.error!, isError: true);
          _clearVoice();
        } else if (s.seconds >= kMaxRecordingSeconds) {
          // Hard cap — commit whatever we have.
          _finishVoice();
        }
      });
      setState(() {
        _voiceSession = session;
        _voiceState = session.current;
      });
    } on VoiceUnavailableException catch (e) {
      if (mounted) ToastOverlay.show(context, message: e.message, isError: true);
    } catch (_) {
      if (mounted) {
        ToastOverlay.show(context,
            message: 'Could not start voice input', isError: true);
      }
    } finally {
      if (mounted) setState(() => _isStartingVoice = false);
    }
  }

  Future<void> _finishVoice() async {
    final session = _voiceSession;
    if (session == null) return;
    _clearVoice();
    final text = await session.stop();
    if (!mounted || text.isEmpty) return;
    setText(joinTranscript(_controller.text, text));
    HapticFeedback.lightImpact();
  }

  Future<void> _cancelVoice() async {
    final session = _voiceSession;
    _clearVoice();
    await session?.cancel();
  }

  void _clearVoice() {
    _voiceSub?.cancel();
    _voiceSub = null;
    if (mounted) {
      setState(() {
        _voiceSession = null;
        _voiceState = const VoiceSessionState();
      });
    }
  }
```

d) In `dispose()`, before `super.dispose()`:

```dart
    _voiceSub?.cancel();
    _voiceSession?.cancel();
```

e) In `build`, make the recording mode swap out the field + actions. Replace the inner `child: Column(` of the bordered input container (the one whose children are the `CupertinoTextField` and the action-row `Padding`) with:

```dart
              child: _voiceSession != null
                  ? VoiceRecordingBar(
                      state: _voiceState,
                      onCancel: _cancelVoice,
                      onDone: _finishVoice,
                    )
                  : Column(
```

(and close the `Column` with a matching `)` — the existing children stay untouched inside it).

f) Add the mic button in the action row between the improve button (Task 12) and the send button:

```dart
                        // Voice dictation
                        GestureDetector(
                          onTap: (isDisabled || _isStartingVoice || _isImproving)
                              ? null
                              : _startVoice,
                          behavior: HitTestBehavior.opaque,
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 8, vertical: 8),
                            child: _isStartingVoice
                                ? const CupertinoActivityIndicator(radius: 9)
                                : Icon(
                                    CupertinoIcons.mic,
                                    size: 20,
                                    color: isDisabled
                                        ? theme.colorScheme.onSurfaceVariant
                                            .withValues(alpha: 0.3)
                                        : theme.colorScheme.onSurfaceVariant,
                                  ),
                          ),
                        ),
```

- [ ] **Step 3: Verify**

Run: `flutter analyze && flutter test`
Expected: analyzer clean; the full mobile suite (including Task 12's improve test, which must still pass with the new build structure) is green.

- [ ] **Step 4: Manual smoke check (requires a device/simulator + voice_access account)**

Run the app (`flutter run`), open a chat, tap the mic: expect the permission prompt, then the recording bar with a moving waveform; speak, tap ✓, and confirm the transcript lands in the text field without sending. Tap ✕ on a second recording and confirm nothing is inserted. If the account lacks `voice_access`, confirm the "Voice input isn't enabled for your account." toast. Record what you observed (or that hardware/manual testing was skipped) in the final report.

- [ ] **Step 5: Commit**

```bash
git add lib/features/chat/widgets/voice_recording_bar.dart lib/features/chat/widgets/chat_input.dart
git commit -m "feat(voice): mic dictation with live waveform in the composer"
```

---

### Task 16: Final verification — both repos

**Files:** none (verification only)

- [ ] **Step 1: lisa full gates**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/lisa
npx tsc --noEmit && npx vitest run
```
Expected: tsc silent; every suite green (new: ai-refine, mint-realtime-token; pre-existing suites untouched).

- [ ] **Step 2: mobile full gates**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/mobile
flutter analyze && flutter test
```
Expected: analyzer clean; all tests green.

- [ ] **Step 3: confirm no lockfile drift in lisa**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/lisa
git status --short package.json package-lock.json bun.lock
```
Expected: no output — this plan adds no npm deps; any diff here is a mistake to revert.

- [ ] **Step 4: report**

Summarize: tasks completed, test counts, any deviations, and the rollout note from the spec — the lisa routes must deploy before or with the mobile release; the web refine auth change ships in the same lisa deploy.

## Rollout / deploy notes (from the spec)

- Mobile hard-depends on the new lisa routes (`/api/mobile/ai/refine`, `/api/mobile/ai/realtime-token`) — deploy lisa first.
- The web `/api/ai/refine` now requires auth AND the composer change that sends the token ships in the same deploy — they must not be split.
- Voice requires the `voice_access` capability on the user and `OPENAI_API_KEY` on the server — both already configured for the web feature.
