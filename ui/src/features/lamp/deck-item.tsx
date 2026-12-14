// Item "Lâmpada": selecionar liga/desliga a lâmpada pelo Home Assistant.
// A UI só fala com o server/ui_server.py (/api/lamp), que guarda o token e
// repassa pro Home Assistant. Escrito pro hub-server.
import { useEffect, useState } from 'react'
import type { DeckItem } from '../../deck'
import { colors } from '../../theme'

type LampState = 'loading' | 'on' | 'off' | 'unavailable' | 'unconfigured' | 'error'

interface LampReply {
  state: LampState
  name?: string
  /** Brilho em %, quando a lâmpada está acesa e é dimerizável. */
  brightness?: number | null
}

const POLL_MS = 5000

async function request(path: string, method: 'GET' | 'POST'): Promise<LampReply> {
  try {
    const r = await fetch(path, { method, cache: 'no-store' })
    if (!r.ok && r.status !== 503) return { state: 'error' }
    return (await r.json()) as LampReply
  } catch {
    return { state: 'error' }
  }
}

// Estado compartilhado: o deck pode remontar sem perder o último estado lido.
let current: LampReply = { state: 'loading' }
const listeners = new Set<(s: LampReply) => void>()
function publish(next: LampReply) {
  current = next
  listeners.forEach((fn) => fn(next))
}

export async function toggleLamp() {
  if (current.state === 'unconfigured') return
  // mostra a troca na hora; a resposta do servidor confirma (ou desfaz)
  if (current.state === 'on' || current.state === 'off') {
    publish({ ...current, state: current.state === 'on' ? 'off' : 'on' })
  }
  publish(await request('/api/lamp/toggle', 'POST'))
}

/** Acende no brilho dado (1–100%). */
export async function setLampBrightness(pct: number) {
  if (current.state === 'unconfigured') return
  if (current.state === 'on' || current.state === 'off') publish({ ...current, state: 'on', brightness: pct })
  publish(await request(`/api/lamp/brightness/${pct}`, 'POST'))
}

function useLamp(): LampReply {
  const [lamp, setLamp] = useState(current)
  useEffect(() => {
    listeners.add(setLamp)
    const poll = () => void request('/api/lamp', 'GET').then(publish)
    poll()
    const id = window.setInterval(poll, POLL_MS)
    return () => {
      listeners.delete(setLamp)
      window.clearInterval(id)
    }
  }, [])
  return lamp
}

const DESCRIPTION: Record<LampState, string> = {
  loading: 'conectando ao home assistant…',
  on: 'acesa · pinçar e soltar no meio pra apagar',
  off: 'apagada · pinçar e soltar pra acender',
  unavailable: 'a lâmpada não está respondendo',
  unconfigured: 'configure server/ha.json no servidor',
  error: 'sem conexão com o home assistant',
}

function BulbIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M24 42c0-6-8-10-8-20a16 16 0 0 1 32 0c0 10-8 14-8 20z"
        fill={on ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path d="M25 49h14M27 55h10" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  )
}

export function useLampItem(): DeckItem {
  const lamp = useLamp()
  const on = lamp.state === 'on'
  return {
    key: 'lamp',
    title: lamp.name || 'Lâmpada',
    description:
      on && lamp.brightness ? `acesa em ${lamp.brightness}% · pinçar e soltar no meio pra apagar` : DESCRIPTION[lamp.state],
    color: on ? colors.limao : colors.areia,
    icon: <BulbIcon on={on} />,
    onPress: () => void toggleLamp(),
    buttons: [
      { position: 'up', title: '100%', onPress: () => void setLampBrightness(100) },
      { position: 'down', title: '1%', onPress: () => void setLampBrightness(1) },
    ],
  }
}
