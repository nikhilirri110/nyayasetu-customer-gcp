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

    expect(fetchMock).toHaveBeenCalledOnce()
    const call = fetchMock.mock.calls[0]
    const [url, init] = call as unknown as [string, RequestInit]
    expect(url).toBe('https://api.openai.com/v1/realtime/client_secrets')
    const body = JSON.parse(init.body as string)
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
