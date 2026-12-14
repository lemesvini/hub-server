// Screensaver: toca, em sequência e sem som, os vídeos de ~/hub-server/media/screensaver.
// A lista vem de /media/screensaver.json (server/ui_server.py). Escrito pro hub-server.
import { useEffect, useMemo, useState } from 'react'

interface Video {
  name: string
  url: string
  type: string
}

// Formatos testados com canPlayType, pra saber o que este navegador toca.
const FORMATS: [string, string][] = [
  ['MP4 · H.264', 'video/mp4; codecs="avc1.42E01E"'],
  ['MP4 · HEVC', 'video/mp4; codecs="hvc1.1.6.L93.B0"'],
  ['MP4 · AV1', 'video/mp4; codecs="av01.0.05M.08"'],
  ['WebM · VP9', 'video/webm; codecs="vp9"'],
  ['WebM · VP8', 'video/webm; codecs="vp8"'],
]

function shuffle<T>(list: T[]): T[] {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

// O relógio do servidor fica em UTC; o horário mostrado é o de Brasília (ou ?tz=...).
const TIME_ZONE = new URLSearchParams(window.location.search).get('tz') || 'America/Sao_Paulo'

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10_000)
    return () => window.clearInterval(id)
  }, [])
  try {
    return now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE })
  } catch {
    return now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  }
}

export default function Screensaver() {
  const [videos, setVideos] = useState<Video[] | null>(null)
  const [index, setIndex] = useState(0)
  const [failures, setFailures] = useState(0)
  const clock = useClock()

  const support = useMemo(() => {
    const probe = document.createElement('video')
    return FORMATS.map(([label, type]) => [label, probe.canPlayType(type) !== ''] as const)
  }, [])

  useEffect(() => {
    let alive = true
    fetch('/media/screensaver.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: Video[]) => {
        if (!alive) return
        const probe = document.createElement('video')
        setVideos(shuffle(list.filter((v) => probe.canPlayType(v.type) !== '')))
      })
      .catch(() => alive && setVideos([]))
    return () => {
      alive = false
    }
  }, [])

  const next = () => setIndex((i) => (videos && videos.length ? (i + 1) % videos.length : 0))
  const onError = () => {
    setFailures((f) => f + 1)
    next()
  }

  const playable = videos && videos.length > 0 && failures < videos.length * 2
  if (playable) {
    const video = videos[index]
    return (
      <div className="saver">
        <video
          key={`${video.url}-${index}`}
          className="saver-video"
          src={video.url}
          autoPlay
          muted
          playsInline
          loop={videos.length === 1}
          onEnded={next}
          onError={onError}
        />
      </div>
    )
  }

  return (
    <div className="saver saver-empty">
      <div className="saver-card">
        <div className="saver-clock">{clock}</div>
        {videos === null ? (
          <p>procurando vídeos…</p>
        ) : (
          <>
            <p>
              {videos.length === 0 && failures === 0
                ? 'Coloque vídeos em ~/hub-server/media/screensaver'
                : 'Os vídeos da pasta não tocaram neste navegador'}
            </p>
            <div className="saver-formats">
              {support.map(([label, ok]) => (
                <span key={label} className={ok ? 'ok' : 'no'}>
                  {label}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
