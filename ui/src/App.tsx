import { useEffect, useMemo, useRef, useState } from 'react'
import ActionDeck from './ActionDeck'
import type { DeckActions, DeckItem } from './deck'
import { engine } from './engine'
import Screensaver from './features/screensaver/Screensaver'
import { muteUntilPinchEnds } from './hooks'
import { useDeckItems } from './items'
import { useSettings } from './settings'

// Parâmetros pela URL do quiosque, ex.: http://127.0.0.1:8080/?idle=30
//   idle  = segundos sem gesto (pinça) até o screensaver (padrão 15)
//   saver = 0 desliga o screensaver automático (o item do deck continua funcionando)
const params = new URLSearchParams(window.location.search)
const IDLE_MS = (Number(params.get('idle')) || 15) * 1000
const SAVER_ON = params.get('saver') !== '0'
// Mão à toa no quarto não acorda: só duas pinças seguidas, com no máximo isso entre elas.
const DOUBLE_PINCH_MS = 1200

export default function App() {
  const items = useDeckItems()
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState<string | null>(null) // key do item com tela aberta
  const [saver, setSaver] = useState(false)
  const saverRef = useRef(false)
  const startSaverRef = useRef<() => void>(() => {})
  const settings = useSettings()
  const openItem = items.find((it) => it.key === open)
  const keepAwakeRef = useRef<(() => boolean) | undefined>(undefined)
  keepAwakeRef.current = openItem?.keepAwake

  useEffect(() => {
    let lastActivity = performance.now()
    let lastPinch = -Infinity

    const start = () => {
      saverRef.current = true
      lastPinch = -Infinity // a pinça que escolheu o item não conta pra acordar
      setSaver(true)
    }
    startSaverRef.current = start

    const wake = () => {
      lastActivity = performance.now()
      if (saverRef.current) {
        saverRef.current = false
        setSaver(false)
        setOpen(null)
      }
    }

    // atividade = gesto (ou pinça fechada), não só mão aparecendo na câmera
    const offState = engine.onState((s) => {
      if (s.pinching && !saverRef.current) lastActivity = performance.now()
    })
    const offEvents = engine.onEvent((ev) => {
      const now = performance.now()
      if (!saverRef.current) {
        lastActivity = now
      } else if (ev.type === 'pinch_down') {
        if (now - lastPinch <= DOUBLE_PINCH_MS) {
          muteUntilPinchEnds() // a soltura desta pinça não seleciona nada no deck
          wake()
        } else {
          lastPinch = now
        }
      }
    })

    const tick = window.setInterval(() => {
      if (saverRef.current || !SAVER_ON) return
      // tela que pede pra ficar acordada (ex.: player com música tocando) conta como atividade
      if (keepAwakeRef.current?.()) lastActivity = performance.now()
      else if (performance.now() - lastActivity >= IDLE_MS) start()
    }, 250)

    // teclado (pra desenvolver): qualquer tecla acorda e conta como atividade
    const onKey = () => wake()
    window.addEventListener('keydown', onKey, true)

    return () => {
      offState()
      offEvents()
      window.clearInterval(tick)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  const actions = useMemo<DeckActions>(() => ({ startScreensaver: () => startSaverRef.current() }), [])

  const select = (item: DeckItem) => {
    if (item.screen) setOpen(item.key)
    item.onPress?.(actions)
  }

  // Brilho por software: uma camada preta por cima de tudo (o navegador não mexe na
  // luz da TV). O do screensaver multiplica o geral.
  const level = (settings.brightness / 100) * (saver ? settings.saver_brightness / 100 : 1)
  const Screen = openItem?.screen
  return (
    <>
      {saver ? (
        <Screensaver />
      ) : (
        <div className="app">
          {Screen ? (
            <Screen onBack={() => setOpen(null)} />
          ) : (
            <ActionDeck items={items} index={index} onIndex={setIndex} onSelect={select} />
          )}
        </div>
      )}
      <div className="dim" style={{ opacity: 1 - level }} />
    </>
  )
}
