import type { CardKind } from './logic'
import type { RecImage } from './rec'
import correctionBg from './assets/card-correction.jpg'
import longBg from './assets/card-long.jpg'
import cyrillic from './assets/playfair-italic-cyrillic.woff2'
import latin from './assets/playfair-italic-latin.woff2'

/** Фон — открытка без слов; имя и фраза дорисовываются. y — строка фразы, имя на строку выше */
const CARD: Record<CardKind, { src: string; phrase: string; y: number; name: string; text: string }> = {
  correction: { src: correctionBg, phrase: 'пора на коррекцию', y: 1001, name: '#E2D0B8', text: '#FFFFFF' },
  long: { src: longBg, phrase: 'давно не виделись', y: 402, name: '#B01217', text: '#14110E' },
}
const X = 58, SIZE = 110, LINE = 125.4, MAX_W = 950

let ready: Promise<unknown> | undefined
const loadFont = () => (ready ??= Promise.all([
  new FontFace('Playfair Card', `url(${cyrillic})`, { style: 'italic', unicodeRange: 'U+0301, U+0400-045F, U+0490-0491' }),
  new FontFace('Playfair Card', `url(${latin})`, { style: 'italic', unicodeRange: 'U+0000-00FF, U+2000-206F' }),
].map(f => f.load().then(x => document.fonts.add(x)))).catch(e => { ready = undefined; throw e }))

/** Открытка-напоминание с именем клиента; без имени остаётся одна фраза */
export async function drawCard(kind: CardKind, name: string): Promise<RecImage> {
  const { src, phrase, y, name: nameColor, text } = CARD[kind]
  const img = new Image()
  img.src = src
  await Promise.all([loadFont(), img.decode()])
  const cv = document.createElement('canvas')
  cv.width = img.naturalWidth; cv.height = img.naturalHeight
  const g = cv.getContext('2d')!
  g.drawImage(img, 0, 0)
  const font = (size: number) => { g.font = `italic 400 ${size}px "Playfair Card", serif` }
  const n = name.trim()
  if (n) {
    let size = SIZE
    font(size)
    while (size > 30 && g.measureText(n + ',').width > MAX_W) font(--size) // длинное имя уменьшаем, пока не поместится
    g.fillStyle = nameColor
    g.fillText(n + ',', X, y - LINE)
  }
  font(SIZE)
  g.fillStyle = text
  g.fillText(n ? phrase : phrase[0].toUpperCase() + phrase.slice(1), X, y)
  const png = await new Promise<Blob>((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('png'))), 'image/png'))
  return { jpeg: cv.toDataURL('image/jpeg', 0.92), png }
}
