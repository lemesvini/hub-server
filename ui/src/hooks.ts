// Hooks do hub-server. Escrito pro hub-server.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { engine, type EngineState, type GestureEvent } from './engine'

export function useEngineStatus() {
  return useSyncExternalStore(engine.subscribeStatus, engine.getStatus)
}

/** Estado mais recente do engine, atualizado no máximo a cada `ms` (pra não
 *  redesenhar a tela inteira 30 vezes por segundo). */
export function useThrottledState(ms = 100): EngineState | null {
  const [state, setState] = useState<EngineState | null>(engine.latest)
  useEffect(() => {
    const id = window.setInterval(() => setState(engine.latest), ms)
    return () => window.clearInterval(id)
  }, [ms])
  return state
}

// Ao acordar com a pinça dupla, a segunda pinça ainda está fechada: a soltura dela
// não pode virar "selecionar" no deck. Os eventos até a pinça terminar são ignorados.
// (Registrado ao carregar o módulo, antes dos hooks: o engine chama na ordem.)
let muted = false
const swallowed = new WeakSet<GestureEvent>()
engine.onEvent((ev) => {
  if (!muted) return
  swallowed.add(ev)
  if (ev.type === 'select' || ev.type === 'cancel' || ev.type === 'drag_end') muted = false
})
export function muteUntilPinchEnds() {
  muted = true
}

/** Comandos de navegação, vindos dos gestos ou do teclado (pra desenvolver). */
export type NavCommand =
  | { type: 'scroll'; dir: 1 | -1 }
  | { type: 'select' }
  | { type: 'back' }
  | { type: 'pad'; slot: 'up' | 'down' } // só teclado: ↑ ↓ apertam os botões do touchpad

export function useNavCommands(handler: (cmd: NavCommand, raw?: GestureEvent) => void) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    const offEvents = engine.onEvent((ev) => {
      if (swallowed.has(ev)) return
      if (ev.type === 'scroll') ref.current({ type: 'scroll', dir: ev.dir }, ev)
      else if (ev.type === 'select') ref.current({ type: 'select' }, ev)
    })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') ref.current({ type: 'scroll', dir: 1 })
      else if (e.key === 'ArrowLeft') ref.current({ type: 'scroll', dir: -1 })
      else if (e.key === 'Enter' || e.key === ' ') ref.current({ type: 'select' })
      else if (e.key === 'ArrowUp') ref.current({ type: 'pad', slot: 'up' })
      else if (e.key === 'ArrowDown') ref.current({ type: 'pad', slot: 'down' })
      else if (e.key === 'Escape' || e.key === 'Backspace') ref.current({ type: 'back' })
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      offEvents()
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}
