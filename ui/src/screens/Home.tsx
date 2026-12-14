// Deck do hub-server, no formato do ActionDeck do hub: tela preta, título em
// cima, imagem do item no meio, descrição embaixo. Escrito pro hub-server.
import { useState, type ReactNode } from 'react'
import HandPad from '../HandPad'
import { useNavCommands } from '../hooks'
import { colors } from '../theme'

export type DeckItemId = 'gesture'

interface DeckItem {
  id: DeckItemId
  title: string
  description: string
  color: string
  icon: ReactNode
}

function HandIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M22 34V14a4 4 0 0 1 8 0v16M30 28V10a4 4 0 0 1 8 0v18M38 28V14a4 4 0 0 1 8 0v20c0 12-7 20-17 20-7 0-11-4-15-11l-5-9a4 4 0 0 1 7-4l4 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

// Itens do deck, na ordem. O abajur entra aqui depois.
const ITEMS: DeckItem[] = [
  {
    id: 'gesture',
    title: 'Gesture Control',
    description: 'veja suas mãos e ajuste a pinça',
    color: colors.lavanda,
    icon: <HandIcon />,
  },
]

const LIFT_MS = 280

export default function Home({ onOpen }: { onOpen: (id: DeckItemId) => void }) {
  const [index, setIndex] = useState(0)
  const [lifting, setLifting] = useState(false)
  const [bump, setBump] = useState(0)

  useNavCommands((cmd) => {
    if (lifting) return
    if (cmd.type === 'scroll') {
      const next = Math.min(ITEMS.length - 1, Math.max(0, index + cmd.dir))
      if (next === index) setBump((b) => b + 1) // sem mais itens: só balança
      setIndex(next)
    } else if (cmd.type === 'select') {
      // como o liftOnPress do hub: o conteúdo sobe e some, depois abre
      setLifting(true)
      window.setTimeout(() => onOpen(ITEMS[index].id), LIFT_MS)
    }
  })

  const item = ITEMS[index]
  return (
    <div className="stage">
      <main className="deck">
        <div key={`${item.id}-${bump}`} className={`deck-item ${lifting ? 'lift' : ''} ${bump ? 'bump' : ''}`}>
          <h1 className="deck-title">{item.title}</h1>
          <div className="tile" style={{ background: item.color }}>
            {item.icon}
          </div>
          <p className="deck-desc">{item.description}</p>
        </div>
        {ITEMS.length > 1 && (
          <div className="deck-dots">
            {ITEMS.map((it, i) => (
              <span key={it.id} className={i === index ? 'on' : ''} />
            ))}
          </div>
        )}
      </main>
      <HandPad hint="pinçar e soltar: abrir · arrastar: navegar" />
    </div>
  )
}
