import { useState, type ChangeEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, PROCEDURES, procsOf, type Client, type Photo } from './db'
import { fmtDate, PHOTOS_KIND, APP, photoHeader, photoOwner, photoSets, today, type PhotoSet } from './logic'
import { Field, Icons, SheetFrame, useSheet } from './ui'

type Kind = Photo['kind']
const KIND: Record<Kind, string> = { before: 'До', after: 'После' }
const ofClient = (id: number) => db.photos.where('clientId').equals(id)
const usePhotos = (id: number) => useLiveQuery(() => ofClient(id).toArray(), [id]) ?? []

// ================= Сохранение снимка =================
/** Через <img>, а не createImageBitmap: так снимок с iPhone не ложится набок */
async function loadImage(f: File) {
  const url = URL.createObjectURL(f)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally { URL.revokeObjectURL(url) }
}
function jpeg(img: HTMLImageElement, max: number, quality: number) {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
  const cv = document.createElement('canvas')
  cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k)
  cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
  const out = cv.toDataURL('image/jpeg', quality)
  cv.width = cv.height = 0 // iPhone сам не спешит освобождать память холста
  if (!out.startsWith('data:image/jpeg')) throw new Error('canvas')
  return out
}

/** Сохранить снимки. Возвращает текст ошибки или '' */
async function addPhotos(files: File[], to: Pick<Photo, 'clientId' | 'proc' | 'start' | 'kind'>): Promise<string> {
  let failed = 0
  for (const f of files) {
    let image: string, thumb: string
    try {
      const img = await loadImage(f)
      image = jpeg(img, 1600, 0.85); thumb = jpeg(img, 400, 0.8)
    } catch { failed++; continue }
    try {
      await db.photos.add({ id: crypto.randomUUID(), ...to, date: today(), at: new Date().toISOString(), image, thumb })
    } catch (e) {
      const full = /quota/i.test((e as Error).name + (e as Error).message)
      return full ? 'Фото не сохранилось: в телефоне не хватает места.' : 'Фото не сохранилось. Попробуйте ещё раз.'
    }
  }
  return failed ? `Не получилось открыть фото: ${failed}. Попробуйте ещё раз.` : ''
}

/** «Снять» сразу открывает камеру, «Из галереи» — выбор готовых снимков (можно несколько) */
function PhotoButtons({ label, onFiles }: { label: string; onFiles: (f: File[]) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    if (!files.length) return
    setBusy(true)
    try { await onFiles(files) } finally { setBusy(false) }
  }
  return (
    <>
      <label className={'btn ghost ph-shoot' + (busy ? ' off' : '')}>
        {busy ? 'Сохраняем…' : <>{Icons.camera}{label}</>}
        <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={pick} />
      </label>
      <label className="link ph-pick">Из галереи<input type="file" accept="image/*" multiple hidden disabled={busy} onChange={pick} /></label>
    </>
  )
}

/** Спросить и удалить. false — передумали */
async function removePhoto(p: Photo) {
  if (!window.confirm(`Удалить фото «${KIND[p.kind]}» от ${fmtDate(p.date)} навсегда?`)) return false
  await db.photos.delete(p.id)
  return true
}

// ================= Раздел в карточке клиента =================
export function Photos({ c }: { c: Client }) {
  const sheet = useSheet()
  const sets = photoSets(usePhotos(c.id))
  return (
    <section>
      <h2>Фото до и после</h2>
      {sets.map((s, i) => <SetCard key={s.proc + s.start} c={c} s={s} open={i === 0} />)}
      <button className="btn ghost" onClick={() => sheet(<SetForm client={c} />)}>{sets.length ? 'Фото для новой процедуры' : 'Добавить фото'}</button>
    </section>
  )
}

function SetCard({ c, s, open }: { c: Client; s: PhotoSet; open: boolean }) {
  const sheet = useSheet()
  const [err, setErr] = useState('')
  const col = (kind: Kind) => (
    <div className="ph-col">
      <b>{KIND[kind]}</b>
      {s[kind].length > 0 && (
        <div className="ph-grid">
          {s[kind].map(p => (
            <div className="ph-item" key={p.id}>
              <button aria-label={`Открыть фото «${KIND[kind]}» от ${fmtDate(p.date)}`} onClick={() => sheet(<PhotoView photo={p} />)}><img src={p.thumb} alt="" /></button>
              <button className="ph-del" aria-label={`Удалить фото «${KIND[kind]}» от ${fmtDate(p.date)}`} onClick={() => removePhoto(p)}>{Icons.cross}</button>
            </div>
          ))}
        </div>
      )}
      <PhotoButtons label="Снять" onFiles={async f => setErr(await addPhotos(f, { clientId: c.id, proc: s.proc, start: s.start, kind }))} />
    </div>
  )
  return (
    <details className="card ph-set" open={open}>
      <summary>
        <div className="grow"><b>{s.proc}</b><small>{fmtDate(s.start)} · до: {s.before.length}, после: {s.after.length}</small></div>
        <span className="chev">›</span>
      </summary>
      <div className="ph-body">
        {err && <div className="alert">{err}</div>}
        <div className="ph-cols">{col('before')}{col('after')}</div>
        {s.before.length > 0 && s.after.length > 0 && <button className="btn" onClick={() => sheet(<Compare s={s} />)}>Сравнить до и после</button>}
        <button className="link ph-pick" onClick={() => sheet(<SetForm client={c} edit={s} />)}>Изменить процедуру или дату</button>
      </div>
    </details>
  )
}

/** Новые фото или исправление процедуры и даты у уже снятых (edit) */
function SetForm({ client, edit }: { client: Client; edit?: PhotoSet }) {
  const close = useSheet()
  // коррекция — это фото «после» к основной процедуре, отдельно её не предлагаем
  const names = Object.keys(PROCEDURES).filter(p => !p.startsWith('Коррекция'))
  if (edit && !names.includes(edit.proc)) names.unshift(edit.proc)
  const [proc, setProc] = useState(() => edit?.proc ?? procsOf(client).filter(p => p.date === today()).map(p => p.name).find(p => names.includes(p)) ?? '')
  const [start, setStart] = useState(edit?.start ?? today())
  const [err, setErr] = useState('')

  async function save() {
    if (!proc) return setErr('Выберите процедуру')
    if (!start) return setErr('Укажите дату')
    await ofClient(client.id).filter(p => p.proc === edit!.proc && p.start === edit!.start).modify({ proc, start })
    close(null)
  }
  async function add(files: File[]) {
    const e = await addPhotos(files, { clientId: client.id, proc, start, kind: 'before' })
    if (e) setErr(e); else close(null)
  }
  return (
    <SheetFrame title={edit ? 'Процедура и дата' : 'Фото до'} onSave={edit ? save : undefined}>
      {err && <div className="alert">{err}</div>}
      <div className="who"><b>{client.name}</b></div>
      <div className="group">
        <span className="label pad">Какая процедура</span>
        <div className="chips pad">
          {names.map(p => <button key={p} className={'chip' + (p === proc ? ' on' : '')} aria-pressed={p === proc} onClick={() => { setProc(p); setErr('') }}>{p}</button>)}
        </div>
        <Field label="Дата процедуры"><input type="date" value={start} onChange={e => setStart(e.target.value)} /></Field>
      </div>
      {edit ? <button className="btn" onClick={save}>Сохранить</button> : proc && start ? (
        <div className="ph-new"><PhotoButtons label="Снять фото до" onFiles={add} /></div>
      ) : <p className="muted hint top-gap">Выберите процедуру, и появится кнопка камеры.</p>}
      {!edit && <p className="muted hint top-gap">Снимок сразу сохранится в карточке. Когда клиент придёт на коррекцию, снимите «после» там же, рядом с этими фото.</p>}
    </SheetFrame>
  )
}

function PhotoView({ photo }: { photo: Photo }) {
  const close = useSheet()
  const p = useLiveQuery(() => db.photos.get(photo.id), [photo.id]) ?? photo
  const other: Kind = p.kind === 'before' ? 'after' : 'before'
  return (
    <SheetFrame title={`${p.proc}: ${KIND[p.kind].toLowerCase()}`} back="Закрыть">
      <img className="ph-full" src={p.image} alt={`Фото ${KIND[p.kind].toLowerCase()}`} />
      <div className="group top-gap">
        <Field label="Когда снято"><input type="date" value={p.date} onChange={e => { if (e.target.value) db.photos.update(p.id, { date: e.target.value }) }} /></Field>
      </div>
      <button className="btn ghost" onClick={async () => { await db.photos.update(p.id, { kind: other }); close(null) }}>Перенести в «{KIND[other]}»</button>
      <button className="btn danger" onClick={async () => { if (await removePhoto(p)) close(null) }}>Удалить фото</button>
    </SheetFrame>
  )
}

function Compare({ s }: { s: PhotoSet }) {
  const [sel, setSel] = useState({ before: 0, after: 0 })
  const kinds: Kind[] = ['before', 'after']
  return (
    <SheetFrame title={s.proc} back="Закрыть">
      <div className="ph-cols ph-compare">
        {kinds.map(k => (
          <figure key={k}>
            <img src={s[k][sel[k]].image} alt={`Фото ${KIND[k].toLowerCase()}`} />
            <figcaption><b>{KIND[k]}</b><small>{fmtDate(s[k][sel[k]].date)}</small></figcaption>
          </figure>
        ))}
      </div>
      {(s.before.length > 1 || s.after.length > 1) && <>
        <p className="muted hint top-gap">Нажмите на маленькое фото, чтобы поставить его в сравнение.</p>
        <div className="ph-cols">
          {kinds.map(k => (
            <div className="ph-grid" key={k}>
              {s[k].map((p, i) => (
                <button key={p.id} className={i === sel[k] ? 'on' : ''} aria-pressed={i === sel[k]} aria-label={`${KIND[k]}, фото ${i + 1}`} onClick={() => setSel({ ...sel, [k]: i })}><img src={p.thumb} alt="" /></button>
              ))}
            </div>
          ))}
        </div>
      </>}
    </SheetFrame>
  )
}

// ================= Копия фотографий =================
/** Отдельный файл: первая строка — чьи фото, дальше по одному фото в строке. Так большая копия не занимает всю память телефона */
export async function photosFile(): Promise<Blob> {
  const ids = await db.photos.toCollection().primaryKeys()
  const owners = (await db.clients.toArray()).map(({ id, name, phone }) => ({ id, name, phone }))
  const parts = [new Blob([JSON.stringify({ app: APP, kind: PHOTOS_KIND, version: 1, exportedAt: new Date().toISOString(), count: ids.length, clients: owners }) + '\n'])]
  for (const id of ids) {
    const p = await db.photos.get(id)
    if (p) parts.push(new Blob([JSON.stringify(p) + '\n']))
  }
  return new Blob(parts)
}
export const isPhotosFile = async (f: File) => (await f.slice(0, 200).text()).includes(`"kind":"${PHOTOS_KIND}"`)

async function* lines(f: File) {
  const reader = f.stream().getReader(), dec = new TextDecoder()
  let parts: string[] = []
  for (;;) {
    const { done, value } = await reader.read()
    const chunk = done ? dec.decode() : dec.decode(value, { stream: true })
    const [first, ...rest] = chunk.split('\n')
    parts.push(first)
    for (const next of rest) { yield parts.join(''); parts = [next] }
    if (done) break
  }
  if (parts.join('')) yield parts.join('')
}

/** Добавить фото из копии к клиентам. Ничего не удаляет, повторная загрузка не создаёт двойников. Возвращает сообщение */
export async function restorePhotos(f: File): Promise<string> {
  const clients = await db.clients.toArray()
  let owner: ((id: number) => number | undefined) | undefined, count = 0, ok = 0, skipped = 0
  for await (const line of lines(f)) {
    if (!owner) { const h = photoHeader(line); count = h.count; owner = photoOwner(h.clients, clients); continue }
    let p: Photo
    try { p = JSON.parse(line) } catch { break } // файл обрывается — ниже скажем, что загрузились не все
    const clientId = owner(p.clientId)
    if (clientId === undefined) { skipped++; continue }
    if (!p.id || !p.image?.startsWith('data:image/jpeg') || !p.thumb?.startsWith('data:image/jpeg')) continue
    await db.photos.put({ ...p, clientId })
    ok++
  }
  return [
    `Фото загружено: ${ok} из ${count}.`,
    skipped ? `Без клиента: ${skipped}. Сначала восстановите основную копию, затем фото ещё раз.` : '',
    ok + skipped < count ? 'Файл повреждён, часть фото прочитать не удалось.' : '',
  ].filter(Boolean).join(' ')
}
