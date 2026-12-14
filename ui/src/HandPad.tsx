// "Touchpad" da TV: no lugar do dedo, a mão. A grade aparece numa janela em volta
// do cursor e some nas bordas, como o brilho do touchpad do hub
// (lemesvini/hub, components/touch-glow.tsx). Escrito pro hub-server.
import { useEffect, useRef } from 'react'
import { PAD_ZONE, padSlotAt, type PadButton } from './deck'
import { engine, type EngineState } from './engine'
import { useEngineStatus, useThrottledState } from './hooks'
import { colors } from './theme'

function draw(ctx: CanvasRenderingContext2D, w: number, h: number, state: EngineState | null) {
  ctx.clearRect(0, 0, w, h)
  const cursor = state?.cursor
  if (!cursor) return
  const cx = cursor[0] * w
  const cy = cursor[1] * h
  // janela elíptica (no hub: 240 x 150 com passo 20, num touchpad de ~390 de largura)
  const ew = w * 0.6
  const eh = ew * 0.625
  const cell = Math.max(8, Math.round(w / 20))

  ctx.strokeStyle = 'rgba(0,0,0,0.16)'
  ctx.lineWidth = Math.max(1, w / 400)
  ctx.beginPath()
  const x0 = Math.floor((cx - ew / 2) / cell) * cell
  const y0 = Math.floor((cy - eh / 2) / cell) * cell
  for (let x = x0; x <= cx + ew / 2; x += cell) {
    ctx.moveTo(x + 0.5, cy - eh / 2)
    ctx.lineTo(x + 0.5, cy + eh / 2)
  }
  for (let y = y0; y <= cy + eh / 2; y += cell) {
    ctx.moveTo(cx - ew / 2, y + 0.5)
    ctx.lineTo(cx + ew / 2, y + 0.5)
  }
  ctx.stroke()

  // máscara: a grade só aparece dentro da elipse, esfumando pra borda
  ctx.save()
  ctx.globalCompositeOperation = 'destination-in'
  ctx.translate(cx, cy)
  ctx.scale(1, eh / ew)
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, ew / 2)
  grad.addColorStop(0, 'rgba(0,0,0,1)')
  grad.addColorStop(0.55, 'rgba(0,0,0,0.85)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.fillRect(-ew / 2, -ew / 2, ew, ew)
  ctx.restore()

  // o "dedo"
  const r = Math.max(6, w * 0.022)
  ctx.beginPath()
  ctx.arc(cx, cy, state.pinching ? r * 1.15 : r, 0, Math.PI * 2)
  ctx.fillStyle = state.pinching ? colors.laranja : colors.tinta
  ctx.fill()
  if (state.pinching && state.drag_steps !== 0) {
    ctx.fillStyle = colors.tinta
    ctx.font = `600 ${Math.round(r * 1.6)}px Unbounded, sans-serif`
    ctx.textAlign = 'center'
    ctx.fillText(`${state.drag_steps > 0 ? '+' : ''}${state.drag_steps}`, cx, cy - r * 2.2)
  }
}

export default function HandPad({ hint, buttons }: { hint: string; buttons?: PadButton[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const status = useEngineStatus()
  const state = useThrottledState(150)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let last: EngineState | null = engine.latest
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.max(1, Math.round(rect.width * dpr))
      canvas.height = Math.max(1, Math.round(rect.height * dpr))
      draw(ctx, canvas.width, canvas.height, last)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    let frame = 0
    const off = engine.onState((s) => {
      last = s
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          draw(ctx, canvas.width, canvas.height, last)
        })
      }
    })
    return () => {
      off()
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])

  const hand = status.connected && Boolean(state?.hand)
  const hover = hand ? padSlotAt(state?.cursor) : null
  return (
    <section className="pad">
      {buttons?.map((b) => (
        <div
          key={b.position}
          className={`pad-button ${b.position} ${hover === b.position ? 'hover' : ''}`}
          style={{ height: `${PAD_ZONE * 100}%` }}
        >
          <span>{b.title}</span>
        </div>
      ))}
      <canvas ref={canvasRef} className="pad-canvas" />
      {!hand && (
        <div className="pad-empty">{status.connected ? 'mostre a mão pra câmera' : 'sem conexão com o engine'}</div>
      )}
      <div className="pad-foot">
        <span className={`dot ${status.connected ? 'on' : 'off'}`} />
        <span>{hint}</span>
      </div>
    </section>
  )
}
