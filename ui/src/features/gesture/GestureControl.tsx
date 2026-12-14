import { useEffect, useRef, useState } from 'react'
import { engine, type GestureEvent, type PinchSettings } from '../../engine'
import { useEngineStatus, useNavCommands, useThrottledState } from '../../hooks'
import HandView from './HandView'

type ItemId = 'pinch_on' | 'pinch_off' | 'back'
const ITEMS: ItemId[] = ['pinch_on', 'pinch_off', 'back']
const STEP = 0.01
const BAR_MAX = 1.5

function describe(ev: GestureEvent): string {
  switch (ev.type) {
    case 'pinch_down':
      return 'pinça fechou'
    case 'select':
      return 'selecionar'
    case 'scroll':
      return ev.dir > 0 ? 'scroll →' : 'scroll ←'
    case 'drag_end':
      return `fim do arrasto (${ev.steps > 0 ? '+' : ''}${ev.steps})`
    case 'cancel':
      return 'pinça cancelada'
  }
}

function pct(v: number) {
  return `${(Math.min(BAR_MAX, Math.max(0, v)) / BAR_MAX) * 100}%`
}

export default function GestureControl({ onBack }: { onBack: () => void }) {
  const status = useEngineStatus()
  const state = useThrottledState(100)
  const [focus, setFocus] = useState(0)
  const [editing, setEditing] = useState<'pinch_on' | 'pinch_off' | null>(null)
  const [last, setLast] = useState<{ text: string; n: number } | null>(null)
  const [cfg, setCfg] = useState<PinchSettings | null>(status.config)
  const cfgRef = useRef(cfg)

  // o engine é quem manda: quando ele confirma um ajuste, a tela segue
  useEffect(() => {
    cfgRef.current = status.config
    setCfg(status.config)
  }, [status.config])

  // vídeo da câmera só enquanto esta tela está aberta
  useEffect(() => {
    engine.setVideo(true)
    return () => engine.setVideo(false)
  }, [])

  useEffect(
    () => engine.onEvent((ev) => setLast((prev) => ({ text: describe(ev), n: (prev?.n ?? 0) + 1 }))),
    [],
  )

  const adjust = (key: 'pinch_on' | 'pinch_off', delta: number) => {
    const current = cfgRef.current
    if (!current) return
    const value = Math.round((current[key] + delta) * 100) / 100
    const next = { ...current, [key]: value }
    cfgRef.current = next
    setCfg(next)
    engine.setConfig({ [key]: value })
  }

  useNavCommands((cmd) => {
    if (cmd.type === 'back') {
      if (editing) setEditing(null)
      else onBack()
      return
    }
    if (editing) {
      if (cmd.type === 'scroll') adjust(editing, cmd.dir * STEP)
      else if (cmd.type === 'select') setEditing(null)
      return
    }
    if (cmd.type === 'scroll') {
      setFocus((f) => Math.min(ITEMS.length - 1, Math.max(0, f + cmd.dir)))
    } else if (cmd.type === 'select') {
      const item = ITEMS[focus]
      if (item === 'back') onBack()
      else setEditing(item)
    }
  })

  const cam = status.camera
  const aspect = cam?.width && cam?.height ? cam.width / cam.height : 4 / 3
  const m = state?.metrics
  const ratio = state?.ratio ?? null
  const hasHand = Boolean(state?.hand)

  let stateText = 'sem mão na imagem'
  if (state?.pinching) {
    stateText =
      state.drag_steps !== 0
        ? `arrastando ${state.drag_steps > 0 ? '→' : '←'} ${state.drag_steps > 0 ? '+' : ''}${state.drag_steps}`
        : 'pinça fechada'
  } else if (hasHand) {
    stateText = 'mão aberta'
  }

  const rowClass = (id: ItemId) =>
    `row ${ITEMS[focus] === id ? 'focused' : ''} ${editing === id ? 'editing' : ''}`

  return (
    <div className="stage">
      <main className="deck deck-camera">
        <h1 className="deck-title">Gesture Control</h1>
        <div className="camera">
          <HandView aspect={aspect} />
          {!status.connected && <div className="camera-note">sem conexão com o engine</div>}
          {status.connected && !state && <div className="camera-note">aguardando a câmera…</div>}
        </div>
        <p className="deck-desc">{stateText}</p>
      </main>

      <aside className="side">
        <section className="block" style={{ background: 'var(--lavanda)' }}>
          <div className="block-label">estado</div>
          <div className={`block-big ${state?.pinching ? 'hot' : ''}`}>{stateText}</div>
          <div className="block-line">
            último gesto:{' '}
            {last ? (
              <strong key={last.n} className="flash">
                {last.text}
              </strong>
            ) : (
              '—'
            )}
          </div>
        </section>

        <section className="block" style={{ background: 'var(--limao)' }}>
          <div className="block-label">pinça</div>
          <div className="bar">
            {cfg && (
              <>
                <div className="zone close" style={{ width: pct(cfg.pinch_on) }} />
                <div className="zone open" style={{ left: pct(cfg.pinch_off), right: 0 }} />
              </>
            )}
            {ratio !== null && <div className="marker" style={{ left: pct(ratio) }} />}
          </div>
          <div className="bar-legend">
            <span>fechada</span>
            <span>razão {ratio !== null ? ratio.toFixed(2) : '—'}</span>
            <span>aberta</span>
          </div>
        </section>

        <section className="block" style={{ background: 'var(--areia)' }}>
          <div className="block-label">ajuste</div>
          <div className={rowClass('pinch_on')}>
            <span>fecha abaixo de</span>
            <strong>{cfg ? cfg.pinch_on.toFixed(2) : '—'}</strong>
          </div>
          <div className={rowClass('pinch_off')}>
            <span>solta acima de</span>
            <strong>{cfg ? cfg.pinch_off.toFixed(2) : '—'}</strong>
          </div>
          <div className={rowClass('back')}>
            <span>voltar ao início</span>
          </div>
          <div className="block-hint">
            {editing ? 'arraste pra mudar · pinçe e solte pra confirmar' : 'arraste pra escolher · pinçe e solte pra editar'}
          </div>
        </section>

        <section className="block" style={{ background: 'var(--ceu)' }}>
          <div className="block-label">desempenho</div>
          <div className="metrics">
            <div>
              <strong>{m ? m.camera_fps.toFixed(0) : '—'}</strong>
              <span>fps câmera</span>
            </div>
            <div>
              <strong>{m ? m.processed_fps.toFixed(0) : '—'}</strong>
              <span>fps proc.</span>
            </div>
            <div>
              <strong>{m ? m.inference_ms.toFixed(0) : '—'}</strong>
              <span>ms modelo</span>
            </div>
            <div>
              <strong>{m ? m.latency_ms.toFixed(0) : '—'}</strong>
              <span>ms total</span>
            </div>
          </div>
        </section>
      </aside>
    </div>
  )
}
