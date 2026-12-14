import { useEffect, useMemo, useRef, useState } from 'react'
import ActionDeck from './ActionDeck'
import type { DeckActions, DeckItem } from './deck'
import { engine } from './engine'
import Screensaver from './features/screensaver/Screensaver'
import { useDeckItems } from './items'

// Parâmetros pela URL do quiosque, ex.: http://127.0.0.1:8080/?idle=300
//   idle  = segundos sem mão até o screensaver (padrão 120)
//   saver = 0 desliga o screensaver automático (o item do deck continua funcionando)
const params = new URLSearchParams(window.location.search)
const IDLE_MS = (Number(params.get('idle')) || 120) * 1000
const SAVER_ON = params.get('saver') !== '0'
const WAKE_MS = 500 // mão visível por esse tempo acorda a tela

export default function App() {
  const items = useDeckItems()
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState<string | null>(null) // key do item com tela aberta
  const [saver, setSaver] = useState(false)
  const saverRef = useRef(false)
  const startSaverRef = useRef<() => void>(() => {})

  useEffect(() => {
    let lastHand = performance.now()
    let handSince: number | null = null
    // Ligado pelo deck, a mão ainda está na câmera: só acorda depois que ela
    // sair e voltar. Pelo tempo ocioso, já começa sem mão.
    let armed = true

    const offState = engine.onState((s) => {
      const now = performance.now()
      if (s.hand) {
        lastHand = now
        if (handSince === null) handSince = now
      } else {
        handSince = null
        armed = true
      }
    })

    const start = (manual: boolean) => {
      saverRef.current = true
      armed = !manual
      handSince = null
      setSaver(true)
    }
    startSaverRef.current = () => start(true)

    const wake = () => {
      lastHand = performance.now()
      if (saverRef.current) {
        saverRef.current = false
        setSaver(false)
        setOpen(null)
      }
    }

    const tick = window.setInterval(() => {
      const now = performance.now()
      if (saverRef.current) {
        if (armed && handSince !== null && now - handSince >= WAKE_MS) wake()
      } else if (SAVER_ON && now - lastHand >= IDLE_MS) {
        start(false)
      }
    }, 250)

    // teclado (pra desenvolver): qualquer tecla acorda e conta como atividade
    const onKey = () => wake()
    window.addEventListener('keydown', onKey, true)

    return () => {
      offState()
      window.clearInterval(tick)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  const actions = useMemo<DeckActions>(() => ({ startScreensaver: () => startSaverRef.current() }), [])

  const select = (item: DeckItem) => {
    if (item.screen) setOpen(item.key)
    item.onPress?.(actions)
  }

  if (saver) return <Screensaver />

  const Screen = items.find((it) => it.key === open)?.screen
  return (
    <div className="app">
      {Screen ? (
        <Screen onBack={() => setOpen(null)} />
      ) : (
        <ActionDeck items={items} index={index} onIndex={setIndex} onSelect={select} />
      )}
    </div>
  )
}
