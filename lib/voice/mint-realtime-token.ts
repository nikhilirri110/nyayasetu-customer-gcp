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
