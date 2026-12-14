// Item "Screensaver": selecionar inicia o screensaver na hora.
import type { DeckItem } from '../../deck'
import dvd from '../../assets/dvd.png'

// Duas faixas (x e y) com tempos diferentes: o translate em % anda exatamente
// o espaço livre do deck, então o DVD bate nas bordas sem medir nada.
function BouncingDvd() {
  return (
    <>
      <div className="dvd-x">
        <div className="dvd-y">
          <img src={dvd} alt="" />
        </div>
      </div>
      <p className="deck-desc">selecione pra iniciar o screensaver</p>
    </>
  )
}

export const screensaverItem: DeckItem = {
  key: 'screensaver',
  content: <BouncingDvd />,
  liftOnPress: true,
  onPress: (actions) => actions.startScreensaver(),
}
