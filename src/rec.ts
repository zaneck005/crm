import type { RecKind } from './logic'
import botox from './assets/rec-botox.jpg'
import lips from './assets/rec-lips.jpg'
import bio from './assets/rec-bio.jpg'
import lipo from './assets/rec-lipo.jpg'

/** Готовые картинки, одинаковые для всех: без имени и обращения, чтобы не отправить имя с ошибкой */
const SRC: Record<RecKind, string> = { botox, lips, bio, lipo }

/** jpeg — для «Поделиться», png — для копирования (буфер обмена принимает только PNG) */
export interface RecImage { jpeg: string; png: Blob }

/** Картинка-рекомендация, готовая к отправке */
export async function loadRec(kind: RecKind): Promise<RecImage> {
  const img = new Image()
  img.src = SRC[kind]
  await img.decode()
  const cv = document.createElement('canvas')
  cv.width = img.naturalWidth; cv.height = img.naturalHeight
  cv.getContext('2d')!.drawImage(img, 0, 0)
  const png = await new Promise<Blob>((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('png'))), 'image/png'))
  return { jpeg: cv.toDataURL('image/jpeg', 0.92), png }
}
