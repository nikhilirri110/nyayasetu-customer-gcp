"use client"

import { useState, useRef, useCallback, useEffect } from 'react'

const DB_NAME = 'intake-audio-backup'
const STORE_NAME = 'chunks'
const DB_VERSION = 1

function openBackupDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function backupChunkToDB(sessionId: string, chunkIndex: number, blob: Blob) {
  try {
    const db = await openBackupDB()
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put({
      id: `${sessionId}__${chunkIndex}`,
      sessionId,
      chunkIndex,
      blob,
      timestamp: Date.now(),
    })
    await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error) })
    db.close()
  } catch (e) {
    console.warn('[audio-backup] Failed to persist chunk to IndexedDB:', e)
  }
}

export async function recoverChunksFromDB(sessionId: string): Promise<{ chunkIndex: number; blob: Blob }[]> {
  try {
    const db = await openBackupDB()
    const tx = db.transaction(STORE_NAME, 'readonly')
    const store = tx.objectStore(STORE_NAME)
    const all: any[] = await new Promise((res, rej) => {
      const req = store.getAll()
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    db.close()
    return all
      .filter((r) => r.sessionId === sessionId)
      .sort((a, b) => a.chunkIndex - b.chunkIndex)
      .map((r) => ({ chunkIndex: r.chunkIndex, blob: r.blob }))
  } catch {
    return []
  }
}

export async function clearBackupDB(sessionId: string) {
  try {
    const db = await openBackupDB()
    const tx = db.transaction(STORE_NAME, 'readwrite')
    const store = tx.objectStore(STORE_NAME)
    const all: any[] = await new Promise((res, rej) => {
      const req = store.getAll()
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    for (const r of all) {
      if (r.sessionId === sessionId) store.delete(r.id)
    }
    await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error) })
    db.close()
  } catch (e) {
    console.warn('[audio-backup] Failed to clear IndexedDB:', e)
  }
}

interface AudioCaptureOptions {
  onChunk?: (blob: Blob, chunkIndex: number) => void
  chunkInterval?: number
  sessionId?: string
}

interface AudioCaptureState {
  isRecording: boolean
  isPaused: boolean
  duration: number
  error: string | null
}

export function useAudioCapture(options: AudioCaptureOptions = {}) {
  const { onChunk, chunkInterval = 5000, sessionId } = options

  const [state, setState] = useState<AudioCaptureState>({
    isRecording: false,
    isPaused: false,
    duration: 0,
    error: null,
  })

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const durationIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const chunkIndexRef = useRef(0)
  const chunksRef = useRef<Blob[]>([])
  const sessionIdRef = useRef(sessionId)

  // Duration tracking — accounts for pauses
  const elapsedBeforePauseRef = useRef(0)
  const lastResumeTimeRef = useRef(0)

  useEffect(() => { sessionIdRef.current = sessionId }, [sessionId])

  const cleanup = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop())
    if (durationIntervalRef.current) clearInterval(durationIntervalRef.current)
  }, [])

  const assembleBlob = useCallback(() => {
    return new Blob(chunksRef.current, { type: 'audio/webm' })
  }, [])

  const startDurationTimer = useCallback(() => {
    if (durationIntervalRef.current) clearInterval(durationIntervalRef.current)
    durationIntervalRef.current = setInterval(() => {
      const running = Math.floor((Date.now() - lastResumeTimeRef.current) / 1000)
      setState(prev => ({
        ...prev,
        duration: elapsedBeforePauseRef.current + running,
      }))
    }, 1000)
  }, [])

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm'
      const mediaRecorder = new MediaRecorder(stream, { mimeType })
      mediaRecorderRef.current = mediaRecorder

      chunkIndexRef.current = 0
      chunksRef.current = []
      elapsedBeforePauseRef.current = 0
      lastResumeTimeRef.current = Date.now()

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          const idx = chunkIndexRef.current
          chunksRef.current.push(event.data)
          if (sessionIdRef.current) {
            backupChunkToDB(sessionIdRef.current, idx, event.data)
          }
          onChunk?.(event.data, idx)
          chunkIndexRef.current++
        }
      }

      mediaRecorder.onerror = (event: Event) => {
        const errorEvent = event as Event & { error?: DOMException }
        console.error('[audio-capture] MediaRecorder error:', errorEvent.error)
        cleanup()
        setState(prev => ({
          ...prev,
          isRecording: false,
          isPaused: false,
          error: `Recording error: ${errorEvent.error?.message || 'unknown'}. Audio saved up to this point.`,
        }))
      }

      stream.getAudioTracks().forEach(track => {
        track.onended = () => {
          console.warn('[audio-capture] Audio track ended unexpectedly')
          if (mediaRecorder.state === 'recording') {
            try { mediaRecorder.stop() } catch {}
          }
          cleanup()
          setState(prev => ({
            ...prev,
            isRecording: false,
            isPaused: false,
            error: 'Microphone disconnected. Audio saved up to this point.',
          }))
        }
      })

      mediaRecorder.start(chunkInterval)
      startDurationTimer()

      setState({
        isRecording: true,
        isPaused: false,
        duration: 0,
        error: null,
      })
    } catch (error: any) {
      setState(prev => ({
        ...prev,
        error: error?.message || 'Failed to access microphone',
      }))
    }
  }, [onChunk, chunkInterval, cleanup, startDurationTimer])

  const pauseRecording = useCallback(() => {
    const mediaRecorder = mediaRecorderRef.current
    if (!mediaRecorder || mediaRecorder.state !== 'recording') return

    mediaRecorder.pause()

    // Freeze the duration counter
    const running = Math.floor((Date.now() - lastResumeTimeRef.current) / 1000)
    elapsedBeforePauseRef.current += running
    if (durationIntervalRef.current) clearInterval(durationIntervalRef.current)

    setState(prev => ({ ...prev, isPaused: true }))
  }, [])

  const resumeRecording = useCallback(() => {
    const mediaRecorder = mediaRecorderRef.current
    if (!mediaRecorder || mediaRecorder.state !== 'paused') return

    mediaRecorder.resume()

    // Resume duration counter from where we left off
    lastResumeTimeRef.current = Date.now()
    startDurationTimer()

    setState(prev => ({ ...prev, isPaused: false }))
  }, [startDurationTimer])

  const stopRecording = useCallback((): Promise<Blob> => {
    return new Promise((resolve) => {
      const mediaRecorder = mediaRecorderRef.current
      if (!mediaRecorder || mediaRecorder.state === 'inactive') {
        resolve(assembleBlob())
        return
      }

      mediaRecorder.onstop = () => {
        resolve(assembleBlob())
      }

      // If paused, resume briefly so stop works
      if (mediaRecorder.state === 'paused') {
        mediaRecorder.resume()
      }

      try {
        mediaRecorder.stop()
      } catch {
        resolve(assembleBlob())
      }

      cleanup()

      setState(prev => ({
        ...prev,
        isRecording: false,
        isPaused: false,
      }))
    })
  }, [assembleBlob, cleanup])

  useEffect(() => {
    return cleanup
  }, [cleanup])

  return {
    ...state,
    // The live mic stream, so a waveform visualization can reuse it instead
    // of opening its own second getUserMedia() — two independent streams
    // means two independent things that both have to release the mic.
    stream: streamRef.current,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    assembleBlob,
  }
}
