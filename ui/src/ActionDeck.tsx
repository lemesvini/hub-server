// Deck do hub-server, no formato do ActionDeck do hub: tela preta, título em
// cima, imagem do item no meio, descrição embaixo. Escrito pro hub-server.
import { useState } from 'react'
import { padSlotAt, type DeckItem } from './deck'
import { engine } from './engine'
import HandPad from './HandPad'
import { useNavCommands } from './hooks'

const LIFT_MS = 280

interface Props {
  items: DeckItem[]
  index: number
  onIndex: (index: number) => void
  onSelect: (item: DeckItem) => void
}

export default function ActionDeck({ items, index, onIndex, onSelect }: Props) {
  const [lifting, setLifting] = useState(false)
  const [bump, setBump] = useState(0)

  useNavCommands((cmd) => {
    if (lifting) return
    if (cmd.type === 'scroll') {
      const next = Math.min(items.length - 1, Math.max(0, index + cmd.dir))
      if (next === index) setBump((b) => b + 1) // sem mais itens: só balança
      onIndex(next)
    } else if (cmd.type === 'pad') {
      items[index].buttons?.find((b) => b.position === cmd.slot)?.onPress()
    } else if (cmd.type === 'select') {
      const item = items[index]
      // cursor em cima de um botão do touchpad: aperta o botão, não o item
      const slot = padSlotAt(engine.latest?.cursor)
      const button = slot && item.buttons?.find((b) => b.position === slot)
      if (button) return button.onPress()
      if (!item.liftOnPress) return onSelect(item)
      // como o liftOnPress do hub: o conteúdo sobe e some, depois abre
      setLifting(true)
      window.setTimeout(() => {
        setLifting(false)
        onSelect(item)
      }, LIFT_MS)
    }
  })

  const item = items[index]
  return (
    <div className="stage">
      <main className="deck">
        <div key={`${item.key}-${bump}`} className={`deck-item ${lifting ? 'lift' : ''} ${bump ? 'bump' : ''}`}>
          {item.title && <h1 className="deck-title">{item.title}</h1>}
          {item.content ??
            (item.image ? (
              <img className={`deck-image ${item.imageClass ?? ''}`} src={item.image} alt="" />
            ) : (
              <div className="tile" style={{ background: item.color }}>
                {item.icon}
              </div>
            ))}
        </div>
        {items.length > 1 && (
          <div className="deck-dots">
            {items.map((it, i) => (
              <span key={it.key} className={i === index ? 'on' : ''} />
            ))}
          </div>
        )}
      </main>
      <HandPad hint="pinçar e soltar: abrir · arrastar: navegar" buttons={item.buttons} />
    </div>
  )
}
