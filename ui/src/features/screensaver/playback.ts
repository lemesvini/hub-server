export interface MediaItem {
  id?: string
  url: string
  name: string
  type: string
  codec?: string
  fallback?: boolean
}

const PHOTO_MS = 10_000
const STALL_MS = 20_000
const FADE_MS = 650
const formats = [
  ['h264', 'video/mp4; codecs="avc1.42E01E"'],
  ['vp8', 'video/webm; codecs="vp8"'],
  ['vp9', 'video/webm; codecs="vp9"'],
]

function retryVideo(item: MediaItem, video: HTMLVideoElement) {
  if (!item.id || item.fallback) return
  const alternative = formats.find(([codec, type]) => codec !== item.codec && video.canPlayType(type))
  if (alternative) {
    void fetch(`/api/screensaver/fallback/${item.id}/${alternative[0]}`, { method: 'POST' })
      .catch(() => {}) // a reprodução continua mesmo se o conversor estiver indisponível
  }
}

function shuffle(items: MediaItem[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
}

// Mantém o item exibido durante a atualização da pasta. Cada volta tem um novo sorteio.
export class Playlist {
  private items: MediaItem[] = []
  private queue: MediaItem[] = []
  private seen = new Set<string>()
  private failed = new Map<string, number>()

  update(items: MediaItem[]) {
    const current = new Set(items.map((item) => item.url))
    for (const [url, until] of this.failed) {
      if (!current.has(url) || until <= Date.now()) this.failed.delete(url)
    }
    this.items = items.filter((item) => !this.failed.has(item.url))
    const queued = new Set(this.queue.map((item) => item.url))
    this.queue = this.queue.filter((item) => current.has(item.url))
    const added = this.items.filter((item) => !queued.has(item.url) && !this.seen.has(item.url))
    if (added.length) {
      this.queue = this.queue.concat(added)
      shuffle(this.queue)
    }
  }

  fail(url: string) {
    this.failed.set(url, Date.now() + 60_000)
    this.queue = this.queue.filter((item) => item.url !== url)
    this.items = this.items.filter((item) => item.url !== url)
  }

  peek(last?: string) {
    if (!this.queue.length) {
      this.seen.clear()
      this.queue = [...this.items]
      shuffle(this.queue)
    }
    if (this.queue.length > 1 && this.queue[0].url === last) {
      this.queue.push(this.queue.shift()!)
    }
    return this.queue[0]
  }

  take(last?: string) {
    const item = this.peek(last)
    if (item) {
      this.queue.shift()
      this.seen.add(item.url)
    }
    return item
  }
}

export function play(folder: HTMLElement, status: (message: string) => void) {
  const playlist = new Playlist()
  let alive = true
  let active: MediaItem | undefined
  let currentLayer: HTMLElement | undefined
  let shown: HTMLElement | undefined
  let preload: HTMLImageElement | HTMLVideoElement | undefined
  let preloadedUrl: string | undefined
  let timer = 0
  let fade = 0
  let refresh = 0
  let empty = ''
  const controller = new AbortController()

  function bufferNext() {
    const next = playlist.peek(active?.url)
    if (next?.url === preloadedUrl) return
    preload = undefined
    preloadedUrl = next?.url
    if (!next || next.url === active?.url) return
    if (next.type.startsWith('image/')) {
      preload = new Image()
    } else {
      preload = document.createElement('video')
      preload.preload = 'metadata'
      preload.muted = true
    }
    preload.src = next.url
  }

  function advance() {
    window.clearTimeout(timer)
    const item = playlist.take(active?.url)
    if (!item) {
      active = undefined
      shown = undefined
      folder.replaceChildren()
      status(empty || 'Nenhum arquivo pôde ser exibido. Tentando novamente…')
      return
    }
    if (item.url === active?.url && item.type.startsWith('image/') && shown) {
      timer = window.setTimeout(advance, PHOTO_MS)
      return
    }
    active = item
    if (currentLayer !== shown) currentLayer?.remove()
    const layer = document.createElement('div')
    currentLayer = layer
    layer.className = 'saver-frame'
    const photo = item.type.startsWith('image/')
    const media = photo ? new Image() : document.createElement('video')
    const current = () => alive && currentLayer === layer && layer.parentElement === folder
    function fail() {
      if (!current()) return
      if (media instanceof HTMLVideoElement) retryVideo(item, media)
      playlist.fail(item.url)
      layer.remove()
      if (shown === layer) shown = undefined
      advance()
    }
    function ready() {
      if (!current() || shown === layer) return
      status('')
      layer.classList.add('visible')
      shown = layer
      window.clearTimeout(fade)
      fade = window.setTimeout(() => {
        while (folder.firstChild && folder.firstChild !== layer) folder.firstChild.remove()
      }, FADE_MS)
      if (photo) {
        window.clearTimeout(timer)
        timer = window.setTimeout(advance, PHOTO_MS)
      }
      bufferNext()
    }
    function watchdog() {
      if (!current()) return
      window.clearTimeout(timer)
      timer = window.setTimeout(fail, STALL_MS)
    }
    media.onerror = fail
    if (media instanceof HTMLImageElement) {
      media.alt = ''
      media.onload = () => {
        if (media.naturalHeight > media.naturalWidth) {
          const background = media.cloneNode() as HTMLImageElement
          background.className = 'saver-blur'
          layer.prepend(background)
        }
        ready()
      }
    } else {
      media.playsInline = true
      media.autoplay = true
      media.muted = true
      media.onplaying = ready
      media.ontimeupdate = watchdog
      media.onended = () => { if (current()) advance() }
    }
    layer.append(media)
    folder.append(layer)
    watchdog()
    media.src = item.url
  }

  async function load() {
    const request = new AbortController()
    const timeout = window.setTimeout(() => request.abort(), 10_000)
    const cancel = () => request.abort()
    controller.signal.addEventListener('abort', cancel)
    try {
      const response = await fetch('/media/screensaver.json', { cache: 'no-store', signal: request.signal })
      if (!response.ok) throw new Error()
      const items: MediaItem[] = await response.json()
      if (!alive) return
      empty = items.length ? '' : 'Aguardando fotos ou vídeos em media/screensaver/'
      playlist.update(items)
      if (!active || !items.some((item) => item.url === active?.url)) advance()
      else if (shown) bufferNext()
    } catch {
      if (alive && !active) status('Não foi possível ler a pasta. Tentando novamente…')
    } finally {
      controller.signal.removeEventListener('abort', cancel)
      window.clearTimeout(timeout)
      if (alive) refresh = window.setTimeout(load, active ? 15_000 : 5_000)
    }
  }
  void load()
  return () => {
    alive = false
    controller.abort()
    window.clearTimeout(refresh)
    window.clearTimeout(fade)
    window.clearTimeout(timer)
    preload = undefined
    folder.replaceChildren()
  }
}
