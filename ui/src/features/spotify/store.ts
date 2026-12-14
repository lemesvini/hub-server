// O que está tocando no Spotify, lido do server/spotify.py (/api/spotify).
// Consulta só enquanto alguém usa (deck ou player); o tempo da faixa anda sozinho
// entre uma consulta e outra. Escrito pro hub-server.
import { useEffect, useState, useSyncExternalStore } from 'react'

export type PlayerState = 'loading' | 'playing' | 'paused' | 'idle' | 'unconfigured' | 'error'

export interface NowPlaying {
  state: PlayerState
  title?: string
  artist?: string
  album?: string
  art?: string | null
  thumb?: string | null
  duration_ms?: number
  progress_ms?: number
  device?: string | null
  /** performance.now() de quando chegou, pra estimar o progresso. */
  at: number
}

const POLL_MS = 4000

let current: NowPlaying = { state: 'loading', at: 0 }
const listeners = new Set<() => void>()
let users = 0
let timer = 0

function publish(next: Omit<NowPlaying, 'at'>) {
  current = { ...next, at: performance.now() }
  listeners.forEach((fn) => fn())
}

async function request(path: string, method: 'GET' | 'POST') {
  try {
    const r = await fetch(path, { method, cache: 'no-store' })
    if (!r.ok && r.status !== 503) return publish({ state: 'error' })
    publish(await r.json())
  } catch {
    publish({ state: 'error' })
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useNowPlaying(): NowPlaying {
  useEffect(() => {
    if (users++ === 0) {
      void request('/api/spotify', 'GET')
      timer = window.setInterval(() => void request('/api/spotify', 'GET'), POLL_MS)
    }
    return () => {
      if (--users === 0) window.clearInterval(timer)
    }
  }, [])
  return useSyncExternalStore(subscribe, () => current)
}

export function isPlaying() {
  return current.state === 'playing'
}

export function progressOf(np: NowPlaying, now = performance.now()) {
  const base = np.progress_ms ?? 0
  const ms = np.state === 'playing' ? base + (now - np.at) : base
  return Math.min(np.duration_ms ?? 0, ms)
}

/** Re-renderiza a cada `ms` (pra barra de progresso andar). */
export function useTick(ms: number) {
  const [, setN] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setN((n) => n + 1), ms)
    return () => window.clearInterval(id)
  }, [ms])
}

export type Command = 'play' | 'pause' | 'next' | 'previous'

export function send(cmd: Command) {
  if (current.state === 'unconfigured') return
  // mostra na hora; a resposta do servidor confirma
  if (cmd === 'play' || cmd === 'pause') {
    publish({ ...current, progress_ms: progressOf(current), state: cmd === 'play' ? 'playing' : 'paused' })
  }
  void request(`/api/spotify/${cmd}`, 'POST')
}

export function togglePlay() {
  send(current.state === 'playing' ? 'pause' : 'play')
}

export function formatTime(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
