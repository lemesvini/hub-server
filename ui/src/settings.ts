// Configurações gerais, salvas no servidor (server/settings.json via /api/settings).
// Escrito pro hub-server.
import { useSyncExternalStore } from 'react'

export interface Settings {
  /** Brilho da interface toda, o tempo todo (10–100%). */
  brightness: number
  /** Brilho extra só no screensaver (0–100%), aplicado por cima do geral. */
  saver_brightness: number
}

let current: Settings = { brightness: 100, saver_brightness: 100 }
const listeners = new Set<() => void>()
let saveTimer = 0
let pending: Partial<Settings> = {}

function emit() {
  listeners.forEach((fn) => fn())
}

// carrega uma vez ao abrir a interface
fetch('/api/settings', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : null))
  .then((saved: Settings | null) => {
    if (saved) {
      current = { ...current, ...saved, ...pending }
      emit()
    }
  })
  .catch(() => {})

/** Muda na hora e salva no servidor logo depois (vários passos viram um pedido só). */
export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  pending = { ...pending, ...patch }
  emit()
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    const body = JSON.stringify(pending)
    pending = {}
    fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {})
  }, 500)
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, () => current)
}
