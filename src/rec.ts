import { flowWords, greeting, type RecKind } from './logic'
import botoxBg from './assets/rec-botox.jpg'
import lipsBg from './assets/rec-lips.jpg'
import bioBg from './assets/rec-bio.jpg'
import lipoBg from './assets/rec-lipo.jpg'
import golos from './assets/golos-text.woff2'

/** Фон — готовая картинка без имени; обращение к клиенту дорисовывается сверху */
const BG: Record<RecKind, { src: string; y: number; maxW: number }> = {
  botox: { src: botoxBg, y: 361, maxW: 390 },
  lips: { src: lipsBg, y: 365, maxW: 400 },
  bio: { src: bioBg, y: 365, maxW: 390 },
  lipo: { src: lipoBg, y: 365, maxW: 390 },
}
const X = 56, SIZE = 24, LINE = 32.64
const font = (bold: boolean, size: number) => `${bold ? 600 : 400} ${size}px "Golos Text", sans-serif`

let ready: Promise<unknown> | undefined
const loadFont = () => (ready ??= new FontFace('Golos Text', `url(${golos})`, { weight: '400 900' }).load()
  .then(f => document.fonts.add(f), e => { ready = undefined; throw e }))

/** jpeg — для «Поделиться», png — для копирования (буфер обмена принимает только PNG) */
export interface RecImage { jpeg: string; png: Blob }

/** Картинка-рекомендация с именем клиента */
export async function drawRec(kind: RecKind, name: string): Promise<RecImage> {
  const { src, y, maxW } = BG[kind]
  const img = new Image()
  img.src = src
  await Promise.all([loadFont(), img.decode()])
  const cv = document.createElement('canvas')
  cv.width = img.naturalWidth; cv.height = img.naturalHeight
  const g = cv.getContext('2d')!
  g.drawImage(img, 0, 0)
  g.fillStyle = '#14110E'

  const { bold, text } = greeting(kind, name)
  // длинное имя не должно заехать на рисунок — уменьшаем его, пока не поместится
  let size = SIZE
  const width = (t: string, b: boolean, s = SIZE) => { g.font = font(b, s); return g.measureText(t).width }
  while (size > 12 && width(bold, true, size) > maxW) size--
  g.font = font(true, size)
  g.fillText(bold, X, y)
  const start = bold ? width(bold, true, size) + width(' ', false) : 0
  g.font = font(false, SIZE)
  flowWords(text, maxW, start, t => width(t, false)).forEach((l, i) => g.fillText(l, i ? X : X + start, y + i * LINE))
  const png = await new Promise<Blob>((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('png'))), 'image/png'))
  return { jpeg: cv.toDataURL('image/jpeg', 0.92), png }
}
