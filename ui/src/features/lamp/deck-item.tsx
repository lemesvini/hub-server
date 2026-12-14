// Item "Lâmpada": selecionar liga/desliga a lâmpada pelo Home Assistant.
// A UI só fala com o server/ui_server.py (/api/lamp), que guarda o token e
// repassa pro Home Assistant. Escrito pro hub-server.
import { useEffect, useState } from 'react'
import type { DeckItem } from '../../deck'
import abajur from '../../assets/abajur.gif'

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

export function useLampItem(): DeckItem {
  const lamp = useLamp()
  return {
    key: 'lamp',
    title: lamp.name || 'Lâmpada',
    image: abajur,
    onPress: () => void toggleLamp(),
    buttons: [
      { position: 'up', title: '100%', onPress: () => void setLampBrightness(100) },
      { position: 'down', title: '1%', onPress: () => void setLampBrightness(1) },
    ],
  }
}
