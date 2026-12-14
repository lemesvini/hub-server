// Desenha o quadro da câmera com os pontos da mão e o cursor virtual.
// Escrito pro hub-server. As ligações entre os pontos seguem a topologia de 21
// pontos do modelo de mão do MediaPipe.
import { useEffect, useRef } from 'react'
import { engine, type EngineState } from '../../engine'
import { colors } from '../../theme'

const CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], // polegar
  [0, 5], [5, 6], [6, 7], [7, 8], // indicador
  [5, 9], [9, 10], [10, 11], [11, 12], // médio
  [9, 13], [13, 14], [14, 15], [15, 16], // anelar
  [13, 17], [17, 18], [18, 19], [19, 20], // mínimo
  [0, 17], // palma
]
const THUMB_TIP = 4
const INDEX_TIP = 8

const JOINT = '#FFFFFF'
const WARM = colors.laranja

function draw(ctx: CanvasRenderingContext2D, w: number, h: number, state: EngineState, frame: ImageBitmap | null) {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  if (frame) ctx.drawImage(frame, 0, 0, w, h)

  const scale = Math.min(w, h)
  const hand = state.hand
  if (hand) {
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(2, scale * 0.006)
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'
    ctx.beginPath()
    for (const [a, b] of CONNECTIONS) {
      ctx.moveTo(hand[a][0] * w, hand[a][1] * h)
      ctx.lineTo(hand[b][0] * w, hand[b][1] * h)
    }
    ctx.stroke()

    const r = Math.max(3, scale * 0.009)
    for (let i = 0; i < hand.length; i++) {
      const tip = i === THUMB_TIP || i === INDEX_TIP
      ctx.fillStyle = tip ? WARM : JOINT
      ctx.beginPath()
      ctx.arc(hand[i][0] * w, hand[i][1] * h, tip ? r * 1.5 : r, 0, Math.PI * 2)
      ctx.fill()
    }

    // linha entre polegar e indicador: mais forte quando a pinça está fechada
    ctx.strokeStyle = state.pinching ? WARM : 'rgba(242,100,48,0.45)'
    ctx.lineWidth = Math.max(2, scale * (state.pinching ? 0.01 : 0.004))
    ctx.beginPath()
    ctx.moveTo(hand[THUMB_TIP][0] * w, hand[THUMB_TIP][1] * h)
    ctx.lineTo(hand[INDEX_TIP][0] * w, hand[INDEX_TIP][1] * h)
    ctx.stroke()
  }

  const cursor = state.cursor
  if (cursor) {
    const cx = cursor[0] * w
    const cy = cursor[1] * h
    const cr = scale * 0.035
    ctx.lineWidth = Math.max(3, scale * 0.008)
    ctx.strokeStyle = state.pinching ? WARM : JOINT
    ctx.fillStyle = state.pinching ? 'rgba(242,100,48,0.5)' : 'rgba(255,255,255,0.12)'
    ctx.beginPath()
    ctx.arc(cx, cy, cr, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    if (state.pinching && state.drag_steps !== 0) {
      ctx.fillStyle = '#fff'
      ctx.font = `600 ${Math.round(scale * 0.045)}px Unbounded, sans-serif`
      ctx.textAlign = 'center'
      ctx.fillText(`${state.drag_steps > 0 ? '+' : ''}${state.drag_steps}`, cx, cy - cr * 1.5)
    }
  }
}

export default function HandView({ aspect }: { aspect: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let disposed = false
    let busy = false
    let pending: { state: EngineState; frame: Blob | null } | null = null
    let bitmap: ImageBitmap | null = null
    let lastState: EngineState | null = null

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.max(1, Math.round(rect.width * dpr))
      canvas.height = Math.max(1, Math.round(rect.height * dpr))
      if (lastState) draw(ctx, canvas.width, canvas.height, lastState, bitmap)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()

    // Decodifica um JPEG por vez; se chegarem quadros enquanto isso, fica só o mais novo.
    const process = async () => {
      while (pending && !disposed) {
        const { state, frame } = pending
        pending = null
        if (frame) {
          try {
            const next = await createImageBitmap(frame)
            if (disposed) {
              next.close()
              break
            }
            bitmap?.close()
            bitmap = next
          } catch {
            // quadro corrompido: mantém o anterior
          }
        }
        lastState = state
        draw(ctx, canvas.width, canvas.height, state, bitmap)
      }
      busy = false
    }

    const off = engine.onState((state, frame) => {
      pending = { state, frame }
      if (!busy) {
        busy = true
        void process()
      }
    })

    return () => {
      disposed = true
      off()
      observer.disconnect()
      bitmap?.close()
    }
  }, [])

  return <canvas ref={canvasRef} className="hand-canvas" style={{ aspectRatio: String(aspect) }} />
}
