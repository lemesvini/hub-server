// Cliente do engine de gestos (engine/hub_engine.py).
// Escrito pro hub-server; o formato das mensagens está descrito no topo do hub_engine.py.

export type Point = [number, number]

export type GestureEvent =
  | { type: 'pinch_down' }
  | { type: 'select' }
  | { type: 'cancel' }
  | { type: 'scroll'; dir: 1 | -1 }
  | { type: 'drag_end'; steps: number }

export interface Metrics {
  camera_fps: number
  processed_fps: number
  inference_ms: number
  latency_ms: number
}

export interface EngineState {
  seq: number
  hand: Point[] | null // 21 pontos, já espelhados, normalizados de 0 a 1
  ratio: number | null
  pinching: boolean
  cursor: Point | null
  drag_steps: number
  events: GestureEvent[]
  metrics: Metrics
}

export interface PinchSettings {
  pinch_on: number
  pinch_off: number
}

export interface CameraInfo {
  width?: number
  height?: number
  format?: string
  driver_fps?: number
}

export interface EngineStatus {
  connected: boolean
  config: PinchSettings | null
  camera: CameraInfo | null
  url: string
}

type StateListener = (state: EngineState, frame: Blob | null) => void
type EventListener = (event: GestureEvent) => void

function defaultUrl(): string {
  // ?engine=ws://192.168.0.251:8765 pra desenvolver de outro computador
  const param = new URLSearchParams(window.location.search).get('engine')
  if (param) return param
  const host = window.location.hostname || '127.0.0.1'
  return `ws://${host}:8765`
}

export class EngineClient {
  private ws: WebSocket | null = null
  private wantVideo = false
  private retryTimer: number | undefined
  private stateListeners = new Set<StateListener>()
  private eventListeners = new Set<EventListener>()
  private statusListeners = new Set<() => void>()
  private status: EngineStatus

  latest: EngineState | null = null

  constructor(url = defaultUrl()) {
    this.status = { connected: false, config: null, camera: null, url }
  }

  connect() {
    if (this.ws) return
    const ws = new WebSocket(this.status.url)
    ws.binaryType = 'arraybuffer'
    this.ws = ws

    ws.onopen = () => {
      this.setStatus({ connected: true })
      if (this.wantVideo) this.send({ t: 'video', on: true })
    }
    ws.onclose = () => {
      this.ws = null
      this.setStatus({ connected: false })
      window.clearTimeout(this.retryTimer)
      this.retryTimer = window.setTimeout(() => this.connect(), 1500)
    }
    ws.onerror = () => ws.close()
    ws.onmessage = (msg) => this.handleMessage(msg.data)
  }

  private handleMessage(data: string | ArrayBuffer) {
    let json: unknown
    let frame: Blob | null = null
    try {
      if (typeof data === 'string') {
        json = JSON.parse(data)
      } else {
        // 4 bytes de tamanho + JSON + JPEG
        const view = new DataView(data)
        const len = view.getUint32(0)
        json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, len)))
        frame = new Blob([new Uint8Array(data, 4 + len)], { type: 'image/jpeg' })
      }
    } catch {
      return
    }
    const msg = json as { t?: string; config?: PinchSettings; camera?: CameraInfo }
    if (msg.t === 'hello') {
      this.setStatus({ config: msg.config ?? null, camera: msg.camera ?? null })
    } else if (msg.t === 'config') {
      this.setStatus({ config: msg.config ?? null })
    } else if (msg.t === 'state') {
      const state = json as EngineState
      this.latest = state
      for (const fn of this.stateListeners) fn(state, frame)
      for (const ev of state.events) for (const fn of this.eventListeners) fn(ev)
    }
  }

  private send(obj: object) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj))
  }

  private setStatus(patch: Partial<EngineStatus>) {
    this.status = { ...this.status, ...patch }
    for (const fn of this.statusListeners) fn()
  }

  setVideo(on: boolean) {
    this.wantVideo = on
    this.send({ t: 'video', on })
  }

  setConfig(patch: Partial<PinchSettings>) {
    this.send({ t: 'config', ...patch })
  }

  getStatus = () => this.status

  subscribeStatus = (fn: () => void) => {
    this.statusListeners.add(fn)
    return () => {
      this.statusListeners.delete(fn)
    }
  }

  onState(fn: StateListener) {
    this.stateListeners.add(fn)
    return () => {
      this.stateListeners.delete(fn)
    }
  }

  onEvent(fn: EventListener) {
    this.eventListeners.add(fn)
    return () => {
      this.eventListeners.delete(fn)
    }
  }
}

export const engine = new EngineClient()
