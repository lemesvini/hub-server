// Configurações gerais: brilho, brilho do screensaver e o Gesture Control.
// Arrastar escolhe a linha; pinçar e soltar edita (arrastar muda o valor) ou abre.
// Escrito pro hub-server.
import { useState } from 'react'
import HandPad from '../../HandPad'
import { useNavCommands } from '../../hooks'
import { updateSettings, useSettings, type Settings } from '../../settings'
import GestureControl from '../gesture/GestureControl'

type RowId = 'brightness' | 'saver_brightness' | 'gesture' | 'back'
const ROWS: RowId[] = ['brightness', 'saver_brightness', 'gesture', 'back']
const STEP = 10
const LIMITS: Record<'brightness' | 'saver_brightness', [number, number]> = {
  brightness: [10, 100],
  saver_brightness: [0, 100],
}

const LABELS: Record<RowId, { title: string; hint: string }> = {
  brightness: { title: 'Brilho geral', hint: 'a tela toda, o tempo todo' },
  saver_brightness: { title: 'Brilho do screensaver', hint: 'só no screensaver, junto com o geral' },
  gesture: { title: 'Gesture Control', hint: 'veja suas mãos e ajuste a pinça' },
  back: { title: 'Voltar', hint: 'volta pro deck' },
}

function Level({ value }: { value: number }) {
  return (
    <div className="level">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={value >= (i + 1) * 10 ? 'on' : ''} />
      ))}
    </div>
  )
}

export default function SettingsScreen({ onBack }: { onBack: () => void }) {
  const settings = useSettings()
  const [focus, setFocus] = useState(0)
  const [editing, setEditing] = useState<keyof Settings | null>(null)
  const [sub, setSub] = useState<'gesture' | null>(null)

  useNavCommands((cmd) => {
    if (sub) return
    if (cmd.type === 'back') {
      if (editing) setEditing(null)
      else onBack()
      return
    }
    if (editing) {
      if (cmd.type === 'scroll') {
        const [low, high] = LIMITS[editing]
        updateSettings({ [editing]: Math.min(high, Math.max(low, settings[editing] + cmd.dir * STEP)) })
      } else if (cmd.type === 'select') {
        setEditing(null)
      }
      return
    }
    if (cmd.type === 'scroll') {
      setFocus((f) => Math.min(ROWS.length - 1, Math.max(0, f + cmd.dir)))
    } else if (cmd.type === 'select') {
      const row = ROWS[focus]
      if (row === 'back') onBack()
      else if (row === 'gesture') setSub('gesture')
      else setEditing(row)
    }
  })

  if (sub === 'gesture') return <GestureControl onBack={() => setSub(null)} />

  return (
    <div className="stage">
      <main className="deck">
        <h1 className="deck-title">Configurações</h1>
        <div className="settings">
          {ROWS.map((row, i) => {
            const value = row === 'brightness' || row === 'saver_brightness' ? settings[row] : null
            return (
              <div
                key={row}
                className={`setting ${i === focus ? 'focused' : ''} ${editing === row ? 'editing' : ''}`}
              >
                <div className="setting-text">
                  <strong>{LABELS[row].title}</strong>
                  <span>{LABELS[row].hint}</span>
                </div>
                {value !== null ? (
                  <div className="setting-value">
                    <Level value={value} />
                    <b>{value}%</b>
                  </div>
                ) : (
                  <div className="setting-value">
                    <b>{row === 'back' ? '‹' : '›'}</b>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <p className="deck-desc">
          {editing ? 'arraste pra mudar · pinçar e soltar pra confirmar' : 'arraste pra escolher · pinçar e soltar pra abrir'}
        </p>
      </main>
      <HandPad hint={editing ? 'arrastar: mudar o valor' : 'arrastar: escolher'} />
    </div>
  )
}
