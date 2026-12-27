import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ALL_PREPS, db, PROCEDURES, procLabel, procsOf, type Proc, type Cert, type Client, type Consent, type Payment, type Service, type Status, type Visit } from './db'
import { addMonths, certInfo, chatLink, consentLink, consentText, matchConsent, missing, certProblem, editDay, fmtDate, fmtPhone, matchClient, normCert, REC_TITLE, recKinds, removeDay, samePhone, today, type RecKind } from './logic'
import { createLink, deleteLinks, fetchSigned, getServer, randomId } from './server'
import { loadRec, type RecImage } from './rec'
import { CERT, Field, Icons, money, PAY, PhoneInput, shareImage, SheetFrame, STATUS, useData, useSheet } from './ui'

const ask = (q: string) => window.confirm(q)

// ================= Кнопка «Отправить рекомендацию» =================
/** Видна, только когда выбрана процедура, для которой есть рекомендация, и указан препарат */
export function RecSend({ procs, phone }: { procs: Proc[]; phone: string }) {
  const kinds = recKinds(procs)
  const [imgs, setImgs] = useState<Partial<Record<RecKind, RecImage>>>({})
  const [sent, setSent] = useState<{ app: string; url: string; copied: boolean } | null>(null)
  const [err, setErr] = useState('')
  const key = kinds.join()

  // картинка готовится заранее: iOS открывает «Поделиться» только сразу по нажатию
  useEffect(() => {
    let live = true
    setImgs({}); setErr(''); setSent(null)
    if (!key) return
    const t = setTimeout(async () => {
      try {
        const done: Partial<Record<RecKind, RecImage>> = {}
        for (const k of key.split(',') as RecKind[]) done[k] = await loadRec(k)
        if (live) setImgs(done)
      } catch { if (live) setErr('Не получилось подготовить картинку. Закройте и откройте приложение ещё раз.') }
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [key])

  /** Скопировать картинку и открыть чат по номеру. Копирование — первым делом: iOS разрешает его только сразу по нажатию */
  async function toChat(app: string, url: string, img: RecImage) {
    let copied = true
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': img.png })]) } catch { copied = false }
    setSent({ app, url, copied })
    if (copied) window.open(url, '_blank', 'noopener') // если iOS не откроет чат сам, ниже останется кнопка
  }

  const wa = chatLink('wa', phone), tg = chatLink('tg', phone)
  if (!kinds.length) return null
  return (
    <div className="group">
      {err && <div className="note muted">{err}</div>}
      <div className="pad-all">
        {kinds.map(k => (
          <div key={k} className="rec-item">
            <button className="btn ghost rec-send" disabled={!imgs[k]} onClick={() => shareImage(REC_TITLE[k], imgs[k]!.jpeg)}>
              {kinds.length > 1 ? 'Отправить: ' + REC_TITLE[k].toLowerCase() : 'Отправить рекомендацию'}
            </button>
            {wa && tg && (
              <>
                <p className="muted rec-hint">Клиента нет в контактах? Отправьте по номеру {fmtPhone(phone)}:</p>
                <div className="actions two">
                  <button className="wa" disabled={!imgs[k]} onClick={() => toChat('WhatsApp', wa, imgs[k]!)}>{Icons.chat}WhatsApp</button>
                  <button className="tg" disabled={!imgs[k]} onClick={() => toChat('Telegram', tg, imgs[k]!)}>{Icons.plane}Telegram</button>
                </div>
              </>
            )}
          </div>
        ))}
        {!wa && <p className="muted rec-hint">Чтобы отправить по номеру, укажите полный телефон клиента в его карточке.</p>}
        {sent && (sent.copied ? (
          <div className="warn">
            <b>Картинка скопирована.</b> В чате {sent.app} нажмите на поле сообщения, выберите «Вставить» и отправьте.
            <a className="btn" href={sent.url} target="_blank" rel="noreferrer">Открыть чат {sent.app}</a>
          </div>
        ) : <div className="alert">Не получилось скопировать картинку. Нажмите кнопку ещё раз или отправьте картинку верхней кнопкой.</div>)}
      </div>
    </div>
  )
}

/** Рекомендация по уже сохранённому приёму — из истории */
export const RecSheet = ({ client, procs, date }: { client: Client; procs: Proc[]; date: string }) => (
  <SheetFrame title="Рекомендация" back="Закрыть">
    <div className="who"><b>{client.name}</b><small>{[date && 'Приём ' + fmtDate(date), ...procs.map(p => p.name)].filter(Boolean).join(' · ')}</small></div>
    <RecSend procs={procs} phone={client.phone} />
  </SheetFrame>
)

// ================= Запись =================
type Draft = Omit<Visit, 'id'> & { id?: number }

export function VisitForm({ visit, preset, newClient }: { visit?: Visit; preset?: Partial<Visit>; newClient?: { name: string; phone: string } }) {
  const close = useSheet()
  const d = useData()
  const [v, setV] = useState<Draft>(() => ({
    clientId: 0, date: today(), time: '10:00', service: '', price: 0, preps: [], notes: '',
    status: 'booked', payment: 'cash', certNumber: '', ...visit, ...preset,
  }))
  const [nc, setNc] = useState(newClient ?? null) // не null — заводим нового клиента
  const [prep, setPrep] = useState('')
  const [err, setErr] = useState('')
  const [warn, setWarn] = useState('')
  const set = (p: Partial<Draft>) => setV(x => ({ ...x, ...p }))
  const client = d.cmap.get(v.clientId)
  const hints = [...new Set([...ALL_PREPS, ...d.visits.flatMap(x => x.preps)])].sort()

  const addPrep = () => {
    const p = prep.trim()
    if (p && !v.preps.includes(p)) set({ preps: [...v.preps, p] })
    setPrep('')
  }

  async function save(force = false) {
    setErr(''); setWarn('')
    if (nc ? !nc.name.trim() : !client) return setErr(nc ? 'Введите имя нового клиента' : 'Выберите клиента')
    if (!v.date || !v.time) return setErr('Укажите дату и время')
    const certNumber = v.payment === 'cert' ? normCert(v.certNumber) : ''
    if (v.payment === 'cert' && (v.status === 'booked' || v.status === 'came')) {
      if (!certNumber) return setErr('Введите номер сертификата')
      const cert = d.certs.find(c => c.number === certNumber)
      const problem = certProblem(cert, certNumber, d.visits, d.clients, v.date, visit?.id)
      if (problem) return setErr(problem)
      const phone = nc ? nc.phone : client!.phone
      if (!force && cert!.phone && phone !== cert!.phone)
        return setWarn(`Телефон клиента не совпадает с телефоном в сертификате: ${fmtPhone(cert!.phone)} (владелец — ${cert!.owner}). Всё равно записать?`)
    }
    const p = prep.trim()
    const preps = p && !v.preps.includes(p) ? [...v.preps, p] : v.preps
    const clientId = nc
      ? await db.clients.add({ name: nc.name.trim(), phone: nc.phone, visitDate: '', procedures: [], contra: '' })
      : client!.id
    await db.visits.put({ ...v, clientId, certNumber, preps } as Visit)
    close(null)
  }

  return (
    <SheetFrame title={visit ? 'Запись' : 'Новая запись'} onSave={() => save()}>
      {err && <div className="alert">{err}</div>}
      {warn && <div className="warn">{warn}<button className="btn" onClick={() => save(true)}>Да, записать</button></div>}

      {nc ? (
        <div className="group">
          <Field label="Новый клиент: имя и фамилия"><input value={nc.name} onChange={e => setNc({ ...nc, name: e.target.value })} /></Field>
          <Field label="Телефон"><PhoneInput value={nc.phone} onChange={phone => setNc({ ...nc, phone })} /></Field>
          <button className="link pad" onClick={() => setNc(null)}>Выбрать из списка клиентов</button>
        </div>
      ) : (
        <ClientPicker clients={d.clients} value={client} onPick={c => set({ clientId: c?.id ?? 0 })} onNew={name => setNc({ name, phone: '' })} />
      )}
      {!nc && client?.contra && <div className="alert">⚠ Противопоказания: {client.contra}</div>}

      <div className="group">
        <div className="row2">
          <Field label="Дата"><input type="date" value={v.date} onChange={e => set({ date: e.target.value })} /></Field>
          <Field label="Время"><input type="time" step={300} value={v.time} onChange={e => set({ time: e.target.value })} /></Field>
        </div>
        <Field label="Услуга">
          <select value={v.service} onChange={e => {
            const s = d.services.find(s => s.name === e.target.value)
            set({ service: e.target.value, ...(s && { price: s.price }) })
          }}>
            <option value="">— выберите —</option>
            {v.service && !d.services.some(s => s.name === v.service) && <option>{v.service}</option>}
            {d.services.map(s => <option key={s.id} value={s.name}>{s.name} · {money(s.price)}</option>)}
          </select>
        </Field>
        <Field label="Цена, ₽"><input type="number" inputMode="numeric" value={v.price || ''} onChange={e => set({ price: +e.target.value })} /></Field>
      </div>

      <div className="group">
        <Field label="Статус">
          <select value={v.status} onChange={e => set({ status: e.target.value as Status })}>
            {Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Оплата">
          <select value={v.payment} onChange={e => set({ payment: e.target.value as Payment })}>
            {Object.entries(PAY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        {v.payment === 'cert' && (
          <Field label="Номер сертификата"><input value={v.certNumber} placeholder="2026-0001" onChange={e => set({ certNumber: e.target.value })} /></Field>
        )}
      </div>

      <div className="group">
        <span className="label pad">Препараты</span>
        {v.preps.length > 0 && (
          <div className="chips pad">
            {v.preps.map(p => <button key={p} className="chip" onClick={() => set({ preps: v.preps.filter(x => x !== p) })}>{p} ✕</button>)}
          </div>
        )}
        <div className="row pad">
          <input list="preps" value={prep} placeholder="Название препарата" onChange={e => setPrep(e.target.value)} onKeyDown={e => e.key === 'Enter' && addPrep()} />
          <button className="btn small" onClick={addPrep}>Добавить</button>
        </div>
        <datalist id="preps">{hints.map(p => <option key={p} value={p} />)}</datalist>
        <Field label="Заметки и рекомендации"><textarea rows={3} value={v.notes} onChange={e => set({ notes: e.target.value })} /></Field>
      </div>

      <RecSend key={v.clientId + (nc?.name ?? '')}
        phone={nc?.phone ?? client?.phone ?? ''}
        procs={[...v.preps, prep].map(p => ({ name: v.service, prep: p }))} />

      {visit && (
        <button className="btn danger" onClick={async () => { if (ask('Удалить эту запись?')) { await db.visits.delete(visit.id); close(null) } }}>
          Удалить запись
        </button>
      )}
    </SheetFrame>
  )
}

function ClientPicker({ clients, value, onPick, onNew }: { clients: Client[]; value?: Client; onPick: (c?: Client) => void; onNew: (name: string) => void }) {
  const [q, setQ] = useState('')
  if (value) return (
    <div className="group picked">
      <div><b>{value.name}</b><small>{fmtPhone(value.phone)}</small></div>
      <button className="link" onClick={() => onPick(undefined)}>Сменить</button>
    </div>
  )
  const found = q.trim() ? clients.filter(c => matchClient(c, q)).slice(0, 6) : []
  return (
    <div className="group">
      <Field label="Клиент"><input value={q} placeholder="Начните вводить имя или телефон" onChange={e => setQ(e.target.value)} /></Field>
      {found.map(c => <button key={c.id} className="pick" onClick={() => onPick(c)}>{c.name} <small>{fmtPhone(c.phone)}</small></button>)}
      <button className="link pad" onClick={() => onNew(/\d/.test(q) ? '' : q.trim())}>+ Новый клиент</button>
    </div>
  )
}

// ================= Процедуры (строки выбора) =================
function ProcRows({ procs, onChange }: { procs: Proc[]; onChange: (p: Proc[]) => void }) {
  const setAt = (i: number, p: Proc) => onChange(procs.map((x, j) => (j === i ? p : x)))
  return (
    <>
      {procs.map((p, i) => (
        <div className="row pad" key={i}>
          <select value={p.name} onChange={e => setAt(i, { ...p, name: e.target.value, prep: '' })}>
            {Object.keys(PROCEDURES).map(x => <option key={x}>{x}</option>)}
          </select>
          <select value={p.prep} onChange={e => setAt(i, { ...p, prep: e.target.value })}>
            <option value="">— препарат —</option>
            {p.prep && !PROCEDURES[p.name]?.includes(p.prep) && <option>{p.prep}</option>}
            {(PROCEDURES[p.name] ?? []).map(x => <option key={x}>{x}</option>)}
          </select>
          <button className="link proc-del" aria-label="Убрать процедуру" onClick={() => onChange(procs.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button className="link pad" onClick={() => onChange([...procs, { name: Object.keys(PROCEDURES)[0], prep: '' }])}>
        {procs.length ? '+ Добавить ещё процедуру' : '+ Добавить процедуру'}
      </button>
    </>
  )
}

// ================= Новый приём =================
/** Начатый, но не сохранённый приём. Лежит в телефоне до конца дня: iPhone может закрыть приложение, пока открыт WhatsApp */
interface VisitDraft { day: string; date: string; procs: Proc[]; sum: string }
function readDrafts(): Record<string, VisitDraft> {
  try {
    return Object.fromEntries(Object.entries(JSON.parse(localStorage.visitDrafts) as Record<string, VisitDraft>).filter(([, x]) => x.day === today()))
  } catch { return {} }
}
function keepDraft(clientId: number, x?: Omit<VisitDraft, 'day'>) {
  const { [clientId]: _, ...rest } = readDrafts()
  localStorage.visitDrafts = JSON.stringify(x ? { ...rest, [clientId]: { ...x, day: today() } } : rest)
}

export function AppointmentForm({ client }: { client: Client }) {
  const close = useSheet()
  const [blank] = useState(() => ({ date: today(), procs: [{ name: Object.keys(PROCEDURES)[0], prep: '' }] as Proc[], sum: '' }))
  const [draft] = useState<VisitDraft | undefined>(() => readDrafts()[client.id])
  const [date, setDate] = useState(draft?.date ?? blank.date)
  const [procs, setProcs] = useState<Proc[]>(draft?.procs ?? blank.procs)
  const [sum, setSum] = useState(draft?.sum ?? '')
  const [err, setErr] = useState('')
  const [again, setAgain] = useState<ReactNode>(null) // чего-то не хватает: кнопка «всё равно» для начатого действия
  const dirty = JSON.stringify({ date, procs, sum }) !== JSON.stringify(blank)
  const had = client.payments?.[date] ?? 0
  const link = useConsentLink(procs.map(p => p.name))
  const busy = useRef(false)

  useEffect(() => {
    setAgain(null) // форму поправили — прежний вопрос уже не к месту
    keepDraft(client.id, dirty ? { date, procs, sum } : undefined)
  }, [date, procs, sum])

  const lack = missing(procs, +sum + had)
  /** Можно ли сохранять. Если чего-то не хватает, спрашиваем; anyway — кнопка, которая доведёт то же действие до конца */
  function check(anyway: ReactNode) {
    const e = !date ? 'Укажите дату' : !procs.length && !(+sum > 0) ? 'Добавьте процедуру или сумму' : ''
    setErr(e)
    setAgain(!e && lack ? anyway : null)
    if (e || lack) scrollTop()
    return !e && !lack
  }
  const trySave = () => { if (check(<button className="btn ghost" onClick={() => save()}>Всё равно сохранить</button>)) save() }
  async function save(consent?: Consent) {
    if (busy.current) return
    busy.current = true
    // данные берём свежие: пока форма открыта, мог прийти ответ на согласие
    await db.clients.where('id').equals(client.id).modify(c => {
      c.visitDate = date
      if (+sum > 0) c.payments = { ...c.payments, [date]: (c.payments?.[date] ?? 0) + +sum } // второй приём в тот же день — суммы складываются
      c.procedures = [...procsOf(c), ...procs.map(p => ({ ...p, date }))]
      if (consent) c.consents = [...(c.consents ?? []), { ...consent, day: date }]
    })
    keepDraft(client.id)
    close(null)
  }

  return (
    <SheetFrame title="Новый приём" onSave={trySave} dirty={dirty} onDiscard={() => keepDraft(client.id)}>
      {err && <div className="alert">{err}</div>}
      {again && (
        <div className="warn">
          <b>Не указано: {lack}.</b>{lack.includes('стоимость') && ' Без суммы приём не попадёт в выручку.'}
          <button className="btn" onClick={() => setAgain(null)}>Заполнить</button>
          {again}
        </div>
      )}
      {draft && !again && <p className="muted hint top-gap">Вы начали этот приём раньше, введённое сохранилось.</p>}
      <div className="who"><b>{client.name}</b><small>{fmtPhone(client.phone)}</small></div>
      {client.contra && <div className="alert">⚠ Противопоказания: {client.contra}</div>}
      <div className="group">
        <Field label="Дата приёма"><input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
      </div>
      <div className="group">
        <span className="label pad">Процедуры и препараты</span>
        <ProcRows procs={procs} onChange={setProcs} />
      </div>
      <RecSend procs={procs} phone={client.phone} />
      <div className="group">
        <Field label="Стоимость, ₽"><input className="sum" type="number" inputMode="numeric" placeholder="0" value={sum} onChange={e => setSum(e.target.value)} /></Field>
        {had > 0 && <div className="note muted">За этот день уже записано {money(had)} — новая сумма прибавится.</div>}
      </div>
      {link.proc && <ConsentSend link={link} phone={client.phone} check={check} onSend={save} wa="Сохранить и отправить согласие" other="Сохранить и отправить другим способом" />}
      <button className={'btn' + (link.proc ? ' ghost' : '')} onClick={trySave}>{link.proc ? 'Сохранить без согласия' : 'Сохранить приём'}</button>
    </SheetFrame>
  )
}

// ================= Согласие на процедуру =================
/** Номер WhatsApp администратора: на него клиенты присылают согласие */
export function MyPhone({ onChange }: { onChange?: (phone: string) => void }) {
  const [v, setV] = useState<string>(localStorage.myPhone ?? '')
  return (
    <Field label="Ваш номер WhatsApp (сюда придёт ответ клиента)">
      <PhoneInput value={v} onChange={p => { localStorage.myPhone = p; setV(p); onChange?.(p) }} />
    </Field>
  )
}

const procLine = (names: string[]) => Object.keys(PROCEDURES).filter(p => names.includes(p)).join(', ') // в порядке списка — так же их покажет страница клиента
const scrollTop = () => document.querySelector('.overlay')?.scrollTo(0, 0)

/** Ссылка на согласие для выбранных процедур. Готовится заранее: iOS открывает WhatsApp и «Поделиться» только сразу по нажатию */
function useConsentLink(names: string[], known?: Consent) {
  const [server] = useState(getServer)
  const [phone, setPhone] = useState<string>(localStorage.myPhone ?? '')
  const [fresh] = useState(() => server ? randomId(10) : [...crypto.getRandomValues(new Uint16Array(2))].map(n => String(n % 10000).padStart(4, '0')).join('-'))
  const [askPhone] = useState(!server && !chatLink('wa', phone))
  const all = Object.keys(PROCEDURES)
  const proc = procLine(names)
  const code = known?.proc === proc ? known.code : fresh // повторная отправка — та же ссылка
  const [saved, setSaved] = useState('') // для какой процедуры ссылка уже есть на сервере
  const [err, setErr] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setErr(''); setSaved('')
    if (!server || !proc) return
    let live = true
    const t = setTimeout(() => createLink(server, code, proc).then(
      () => { if (live) setSaved(proc) }, e => { if (live) setErr(e.message) }), 400)
    return () => { live = false; clearTimeout(t) }
  }, [server, code, proc, attempt])

  return {
    server, proc, err, askPhone, setPhone, retry: () => setAttempt(attempt + 1),
    ready: !!proc && (server ? saved === proc : !!chatLink('wa', phone)),
    text: consentText(server ? `${server.url}/${code}` : consentLink(new URL(import.meta.env.BASE_URL + 'consent', location.origin).href, all.flatMap((p, i) => names.includes(p) ? [i] : []), phone, code)),
    consent: (): Consent => ({ code, proc, sent: today(), ...(server && { auto: true }) }),
  }
}

/** Кнопки отправки согласия. check — проверить форму до открытия WhatsApp, onSend — сохранить отметку об отправке.
 *  В check передаётся кнопка «всё равно»: iOS открывает WhatsApp и «Поделиться» только прямо по нажатию, поэтому отправляет она сама */
function ConsentSend({ link, phone, check = () => true, onSend, wa, other }: {
  link: ReturnType<typeof useConsentLink>; phone: string; check?: (anyway: ReactNode) => boolean; onSend: (c: Consent) => void; wa: string; other: string
}) {
  const chat = chatLink('wa', phone)
  const href = link.ready && chat ? chat + '?text=' + encodeURIComponent(link.text) : undefined
  const anyway = 'Всё равно сохранить и отправить'
  async function share() {
    try { await navigator.share({ text: link.text }) } catch { return } // закрыли меню — значит, не отправили
    onSend(link.consent())
  }
  return (
    <>
      {link.err && <div className="alert">{link.err}<button className="link" onClick={link.retry}>Повторить</button></div>}
      {link.askPhone && <div className="group"><MyPhone onChange={link.setPhone} /></div>}
      {chat
        ? <a className={'btn' + (link.ready ? '' : ' off')} aria-disabled={!link.ready} href={href}
            target="_blank" rel="noreferrer" onClick={e => {
              if (link.ready && check(<a className="btn ghost" href={href} target="_blank" rel="noreferrer" onClick={() => onSend(link.consent())}>{anyway}</a>)) onSend(link.consent())
              else e.preventDefault()
            }}>{wa}</a>
        : <p className="muted hint top-gap">Чтобы отправить согласие в WhatsApp, укажите полный телефон клиента.</p>}
      {'share' in navigator && <button className="btn ghost" disabled={!link.ready} onClick={() => { if (check(<button className="btn ghost" onClick={share}>{anyway}</button>)) share() }}>{other}</button>}
    </>
  )
}

export function ConsentForm({ client, preset = [], day, note }: { client: Client; preset?: string[]; day?: string; note?: ReactNode }) {
  const close = useSheet()
  const [names, setNames] = useState(preset)
  const [known] = useState(() => (client.consents ?? []).filter(x => x.auto && !x.text && (x.day ?? day) === day).pop())
  const link = useConsentLink(names, known)

  async function sent(consent: Consent) {
    // данные берём свежие: карточку могли изменить, пока окно открыто
    await db.clients.where('id').equals(client.id).modify(c => { c.consents = [...(c.consents ?? []).filter(x => x.code !== consent.code), { ...consent, ...(day && { day }) }] })
    close(null)
  }

  return (
    <SheetFrame title="Согласие">
      <div className="who"><b>{client.name}</b><small>{fmtPhone(client.phone)}</small></div>
      {note && <div className="warn">{note}</div>}
      <div className="group">
        <span className="label pad">На какую процедуру</span>
        <div className="chips pad">
          {Object.keys(PROCEDURES).map(p => (
            <button key={p} className={'chip' + (names.includes(p) ? ' on' : '')} aria-pressed={names.includes(p)}
              onClick={() => setNames(names.includes(p) ? names.filter(x => x !== p) : [...names, p])}>{p}</button>
          ))}
        </div>
      </div>
      <ConsentSend link={link} phone={client.phone} onSend={sent} wa="Отправить в WhatsApp" other="Отправить другим способом" />
      <p className="muted hint top-gap">{link.server
        ? 'Клиент получит ссылку, отметит пункты и нажмёт «Отправить согласие». Отметка «Согласие получено» появится в карточке сама.'
        : 'Клиент получит ссылку, отметит пункты и пришлёт вам ответ в WhatsApp. Скопируйте его сообщение и нажмите в карточке «Вставить согласие».'}</p>
    </SheetFrame>
  )
}

// ================= Изменить приём =================
const dayProcs = (c: Client, day: string) => procsOf(c).filter(p => (p.date ?? '') === day)

/** Удалить приём. Если в этот день несколько процедур, сначала спрашиваем, какие из них: настоящий приём не должен пропасть вместе с лишним.
 *  Возвращает окно с выбором, true — удалено, false — передумали или нет связи */
export async function askDelete(client: Client, day: string, onError: (e: string) => void): Promise<ReactNode | boolean> {
  const procs = dayProcs(client, day), sum = client.payments?.[day] ?? 0
  if (procs.length > 1) return <DeletePick client={client} day={day} />
  const what = [...procs.map(procLabel), sum > 0 && money(sum)].filter(Boolean).join(', ')
  if (!ask(`Удалить приём ${day ? 'за ' + fmtDate(day) : 'без даты'}?\n${what}`
    + (pendingOf(client, day).some(x => !x.skip) ? '\n\nНеподписанное согласие тоже уберётся, ссылка у клиента перестанет открываться.' : ''))) return false
  return deleteProcs(client, day, [], 0, onError)
}

const pendingOf = (c: Client, day: string) => (day ? (c.consents ?? []).filter(x => !x.text && (x.day ?? x.sent) === day) : [])

/** Оставить за день только процедуры keep и сумму sum. Неподписанные согласия на удалённое убираются, а общие — исправляются в той же ссылке */
async function deleteProcs(client: Client, day: string, keep: Proc[], sum: number, onError: (e: string) => void): Promise<boolean> {
  const names = keep.map(p => p.name)
  // согласие → какие процедуры в нём останутся ('' — убрать совсем)
  const next = new Map(pendingOf(client, day).map(x => [x.code, procLine(x.proc.split(', ').filter(n => names.includes(n)))]))
  const server = getServer(), ids = pendingOf(client, day).filter(x => x.auto && next.get(x.code) !== x.proc).map(x => x.code)
  let signed: Awaited<ReturnType<typeof fetchSigned>> = {}
  if (server && ids.length) try {
    signed = await fetchSigned(server, ids) // клиент мог подписать только что — такое согласие сохраняем
    const open = ids.filter(id => !signed[id]), drop = open.filter(id => !next.get(id))
    for (const id of open) if (next.get(id)) await createLink(server, id, next.get(id)!)
    if (drop.length) await deleteLinks(server, drop)
  } catch (e) { onError('Приём не удалён. ' + (e as Error).message); return false }
  await db.clients.where('id').equals(client.id).modify(c => {
    Object.assign(c, keep.length ? editDay(procsOf(c), c.payments, day, { date: day, procs: keep, sum }) : removeDay(procsOf(c), c.payments, day))
    for (const x of c.consents ?? []) {
      if (!x.text && signed[x.code]) Object.assign(x, { got: signed[x.code].date, text: signed[x.code].text })
      else if (!x.text && x.auto && next.get(x.code)) x.proc = next.get(x.code)!
    }
    if (c.consents) c.consents = c.consents.filter(x => x.text || next.get(x.code) !== '')
  })
  return true
}

function DeletePick({ client, day }: { client: Client; day: string }) {
  const close = useSheet()
  const procs = dayProcs(client, day), was = client.payments?.[day] ?? 0
  const [off, setOff] = useState<number[]>([])
  const [sum, setSum] = useState(String(was || ''))
  const [err, setErr] = useState('')
  const busy = useRef(false)
  const all = off.length === procs.length
  async function del() {
    if (busy.current) return
    busy.current = true
    if (await deleteProcs(client, day, procs.filter((_, i) => !off.includes(i)), +sum, e => { setErr(e); scrollTop() })) close(null)
    else busy.current = false
  }
  return (
    <SheetFrame title="Что удалить?">
      {err && <div className="alert">{err}</div>}
      <div className="who"><b>{client.name}</b><small>{day ? 'Приём ' + fmtDate(day) : 'Приём без даты'}, процедур: {procs.length}</small></div>
      <div className="group">
        <span className="label pad">Отметьте только лишнее</span>
        {procs.map((p, i) => (
          <label className="item" key={i}>
            <input type="checkbox" checked={off.includes(i)} onChange={() => setOff(off.includes(i) ? off.filter(x => x !== i) : [...off, i])} />
            <div className="grow"><b>{p.name}</b><small>{p.prep || 'без препарата'}</small></div>
          </label>
        ))}
      </div>
      {day && off.length > 0 && !all && (
        <div className="group">
          <Field label="Стоимость за день после удаления, ₽"><input className="sum" type="number" inputMode="numeric" placeholder="0" value={sum} onChange={e => setSum(e.target.value)} /></Field>
          {was > 0 && <div className="note muted">Сейчас за этот день записано {money(was)}. Если в эту сумму вошло лишнее, исправьте её.</div>}
        </div>
      )}
      {all && <div className="warn"><b>Удалится весь день:</b> все процедуры{was > 0 && ` и сумма ${money(was)}`}.</div>}
      <button className="btn danger" disabled={!off.length} onClick={del}>{all ? 'Удалить весь день' : 'Удалить отмеченное'}</button>
    </SheetFrame>
  )
}

export function VisitEdit({ client, date: day }: { client: Client; date: string }) {
  const close = useSheet()
  const was = dayProcs(client, day)
  const [date, setDate] = useState(day)
  const [procs, setProcs] = useState<Proc[]>(was)
  const [sum, setSum] = useState(String(client.payments?.[day] || ''))
  const [err, setErr] = useState('')
  const busy = useRef(false)
  const [blank] = useState(() => JSON.stringify([date, procs, sum]))
  const fail = (e: string) => { busy.current = false; setErr(e); scrollTop() }

  async function save() {
    if (busy.current) return
    if (day && !date) return fail('Укажите дату')
    if (!procs.length && !(date && +sum > 0)) return fail('Добавьте процедуру или сумму. Чтобы убрать приём, нажмите «Удалить приём».')
    busy.current = true
    const before = procLine(was.map(p => p.name)), after = procLine(procs.map(p => p.name))
    const mine = (x: Consent) => !x.skip && x.proc === before && (x.day ?? x.sent) === day
    let sent = before !== after && after ? (client.consents ?? []).filter(mine).pop() : undefined
    let fixed = false
    const server = getServer()
    if (sent?.auto && !sent.text && server) {
      try {
        // клиент ещё не ответил — в уже отправленной ссылке меняем процедуру
        if (!(await fetchSigned(server, [sent.code]))[sent.code]) { await createLink(server, sent.code, after); fixed = true }
      } catch (e) { return fail('Приём не изменён. ' + (e as Error).message) }
    }
    // процедур не осталось, только сумма: неподписанное согласие больше не нужно, иначе оно так и ждало бы ответа
    if (!after && pendingOf(client, day).length && !(await deleteProcs(client, day, [], 0, e => fail(e.replace('не удалён', 'не изменён'))))) return
    await db.clients.where('id').equals(client.id).modify(c => {
      Object.assign(c, editDay(procsOf(c), c.payments, day, { date, procs, sum: +sum }))
      for (const x of c.consents ?? []) {
        if (fixed && x.code === sent!.code) x.proc = after
        if (x.day === day) x.day = date
      }
    })
    close(sent && !fixed
      ? <ConsentForm client={client} preset={procs.map(p => p.name)} day={date} note={<><b>Приём исправлен.</b> Прежнее согласие было на другую процедуру: {before}. Отправьте клиенту новое.</>} />
      : null)
  }
  async function del() {
    if (busy.current) return
    busy.current = true
    const r = await askDelete(client, day, fail)
    if (r) close(r === true ? null : r); else busy.current = false
  }

  return (
    <SheetFrame title="Изменить приём" onSave={save} dirty={JSON.stringify([date, procs, sum]) !== blank}>
      {err && <div className="alert">{err}</div>}
      <div className="who"><b>{client.name}</b><small>{fmtPhone(client.phone)}</small></div>
      <div className="group">
        <Field label="Дата приёма"><input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
      </div>
      <div className="group">
        <span className="label pad">Процедуры и препараты</span>
        <ProcRows procs={procs} onChange={setProcs} />
      </div>
      {date && <div className="group">
        <Field label="Стоимость, ₽"><input className="sum" type="number" inputMode="numeric" placeholder="0" value={sum} onChange={e => setSum(e.target.value)} /></Field>
      </div>}
      <button className="btn" onClick={save}>Сохранить</button>
      <button className="btn danger" onClick={del}>Удалить приём</button>
    </SheetFrame>
  )
}

/** Сохранить ответ клиента в карточке. Возвращает текст ошибки или '' */
export async function saveConsent(clientId: number, text: string): Promise<string> {
  return db.transaction('rw', db.clients, async () => {
    const all = await db.clients.toArray()
    const c = all.find(x => x.id === clientId)!
    const r = matchConsent(text, c, all)
    if ('error' in r) return r.error
    await db.clients.update(clientId, { consents: c.consents!.map((x, i) => (i === r.index ? { ...x, got: today(), text: r.text } : x)) })
    return ''
  })
}

/** Вставка вручную — если телефон не дал прочитать скопированное или сообщение не подошло */
export function ConsentPaste({ client, text: initial, error }: { client: Client; text: string; error: string }) {
  const close = useSheet()
  const [text, setText] = useState(initial)
  const [err, setErr] = useState(error)
  async function save() {
    const e = await saveConsent(client.id, text)
    if (e) setErr(e); else close(null)
  }
  return (
    <SheetFrame title="Вставить согласие" onSave={save}>
      {err && <div className="alert">{err}</div>}
      <div className="who"><b>{client.name}</b></div>
      <div className="group">
        <Field label="Сообщение клиента из WhatsApp"><textarea rows={12} value={text} placeholder="Нажмите сюда и выберите «Вставить»" onChange={e => { setText(e.target.value); setErr('') }} /></Field>
      </div>
      <button className="btn" onClick={save}>Сохранить согласие</button>
    </SheetFrame>
  )
}

// ================= Клиент =================
export function ClientForm({ client, onAdded }: { client?: Client; onAdded?: (id: number) => void }) {
  const close = useSheet()
  const [c, setC] = useState<Omit<Client, 'id'> & { id?: number }>(() => ({ name: '', visitDate: '', procedures: [], contra: '', ...client, phone: client?.phone || '7' }))
  const [blank] = useState(() => JSON.stringify(c))
  const twin = samePhone(useData().clients, c.phone, client?.id)
  const [err, setErr] = useState('')
  const set = (p: Partial<Client>) => setC(x => ({ ...x, ...p }))

  const busy = useRef(false)

  async function save() {
    if (busy.current) return
    if (!c.name.trim()) return setErr('Введите имя')
    busy.current = true
    const contacts = { name: c.name.trim(), phone: c.phone === '7' ? '' : c.phone, max: c.max, contra: c.contra }
    // у существующего меняем только эти поля: пока форма открыта, мог прийти ответ на согласие
    if (client) await db.clients.update(client.id, contacts)
    const id = client?.id ?? await db.clients.add({ visitDate: '', procedures: [], ...contacts } as Omit<Client, 'id'>)
    close(null)
    if (!client) onAdded?.(id as number) // сразу в карточку: процедуру и согласие добавляют там, в «Новом приёме»
  }
  async function del() {
    const visits = db.visits.where('clientId').equals(client!.id)
    const n = await visits.count()
    const kept = client!.consents?.some(x => x.text) ? ' Полученные согласия тоже удалятся.' : ''
    const photos = db.photos.where('clientId').equals(client!.id)
    const shots = await photos.count()
    const lost = kept + (shots ? ` Фото до и после (${shots}) тоже удалятся.` : '')
    if (!ask(n ? `Удалить клиента и все его записи (${n})?${lost}` : 'Удалить клиента?' + lost)) return
    const server = getServer(), ids = (client!.consents ?? []).filter(x => x.auto).map(x => x.code)
    if (server && ids.length) try { await deleteLinks(server, ids) } catch (e) { return setErr('Клиент не удалён. ' + (e as Error).message) }
    await db.transaction('rw', db.clients, db.visits, db.photos, async () => { await visits.delete(); await photos.delete(); await db.clients.delete(client!.id) })
    close(null)
  }

  return (
    <SheetFrame title={client ? 'Клиент' : 'Новый клиент'} onSave={save} dirty={JSON.stringify(c) !== blank}>
      {err && <div className="alert">{err}</div>}
      <div className="group">
        <Field label="Имя и фамилия"><input value={c.name} onChange={e => set({ name: e.target.value })} /></Field>
        <Field label="Телефон"><PhoneInput value={c.phone} onChange={phone => set({ phone })} /></Field>
        {twin && <div className="twin">
          Этот телефон уже есть у клиента <b>{twin.name}</b>.
          {onAdded && <button className="link" onClick={() => { close(null); onAdded(twin.id) }}>Открыть карточку: {twin.name}</button>}
        </div>}
        <Field label="Ссылка на профиль в MAX (если есть)"><input type="url" placeholder="https://max.ru/u/..." value={c.max ?? ''} onChange={e => set({ max: e.target.value.trim() })} /></Field>
      </div>
      <div className="group">
        <Field label="Противопоказания и аллергии"><textarea className="red" rows={3} value={c.contra} onChange={e => set({ contra: e.target.value })} /></Field>
      </div>
      {client && procsOf(client).length > 0 && <p className="muted hint">Процедуры, дата и сумма исправляются кнопкой «Изменить приём» в карточке и в истории приёмов.</p>}
      {!client && <button className="btn" onClick={save}>Сохранить</button>}
      {client && <button className="btn danger" onClick={del}>Удалить клиента</button>}
    </SheetFrame>
  )
}

// ================= Сертификат =================
export function CertForm({ cert, number }: { cert?: Cert; number?: string }) {
  const close = useSheet()
  const d = useData()
  const t = today()
  const [c, setC] = useState<Omit<Cert, 'id'> & { id?: number }>(cert ?? {
    number: number!, owner: '', phone: '', service: '', amount: 0, issued: t, expires: addMonths(t, 3), buyer: '', notes: '',
  })
  const [err, setErr] = useState('')
  const set = (p: Partial<Cert>) => setC(x => ({ ...x, ...p }))
  const info = cert && certInfo(cert, d.visits)

  async function save() {
    const num = normCert(c.number)
    if (!num) return setErr('Введите номер')
    if (d.certs.some(x => x.number === num && x.id !== c.id)) return setErr(`Сертификат № ${num} уже есть в реестре`)
    if (!c.owner.trim()) return setErr('Укажите владельца')
    await db.certs.put({ ...c, number: num } as Cert)
    close(null)
  }
  async function del() {
    if (info?.visit) return setErr('По сертификату есть запись — сначала удалите или отмените её')
    if (ask(`Удалить сертификат № ${cert!.number}?`)) { await db.certs.delete(cert!.id); close(null) }
  }

  return (
    <SheetFrame title={cert ? 'Сертификат' : 'Новый сертификат'} onSave={save}>
      {err && <div className="alert">{err}</div>}
      {info && (
        <div className="group pad-all">
          <span className={'badge ' + info.state}>{CERT[info.state]}</span>
          {info.visit && <p className="muted">
            {info.state === 'used' ? 'Использован ' : 'Запись на '}{fmtDate(info.visit.date)} в {info.visit.time} — {d.cmap.get(info.visit.clientId)?.name ?? 'клиент удалён'}
          </p>}
        </div>
      )}
      <div className="group">
        <Field label="Номер"><input value={c.number} readOnly={!!info?.visit} onChange={e => set({ number: e.target.value })} /></Field>
        <Field label="Владелец"><input value={c.owner} onChange={e => set({ owner: e.target.value })} /></Field>
        <Field label="Телефон владельца"><PhoneInput value={c.phone} onChange={phone => set({ phone })} /></Field>
        <Field label="Услуга">
          <select value={c.service} onChange={e => {
            const s = d.services.find(s => s.name === e.target.value)
            set({ service: e.target.value, ...(s && { amount: s.price }) })
          }}>
            <option value="">— любая / на сумму —</option>
            {c.service && !d.services.some(s => s.name === c.service) && <option>{c.service}</option>}
            {d.services.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Номинал, ₽"><input type="number" inputMode="numeric" value={c.amount || ''} onChange={e => set({ amount: +e.target.value })} /></Field>
      </div>
      <div className="group">
        <div className="row2">
          <Field label="Дата выдачи"><input type="date" value={c.issued} onChange={e => set({ issued: e.target.value, ...(!cert && { expires: addMonths(e.target.value, 3) }) })} /></Field>
          <Field label="Действует до"><input type="date" value={c.expires} onChange={e => set({ expires: e.target.value })} /></Field>
        </div>
        <Field label="Кто купил"><input value={c.buyer} onChange={e => set({ buyer: e.target.value })} /></Field>
        <Field label="Заметки"><textarea rows={2} value={c.notes} onChange={e => set({ notes: e.target.value })} /></Field>
      </div>
      {cert && <button className="btn danger" onClick={del}>Удалить сертификат</button>}
    </SheetFrame>
  )
}

// ================= Услуга =================
export function ServiceForm({ service }: { service?: Service }) {
  const close = useSheet()
  const [s, setS] = useState<Omit<Service, 'id'> & { id?: number }>(service ?? { name: '', price: 0, duration: 60 })
  const [err, setErr] = useState('')
  async function save() {
    if (!s.name.trim()) return setErr('Введите название')
    await db.services.put({ ...s, name: s.name.trim() } as Service)
    close(null)
  }
  return (
    <SheetFrame title={service ? 'Услуга' : 'Новая услуга'} onSave={save}>
      {err && <div className="alert">{err}</div>}
      <div className="group">
        <Field label="Название"><input value={s.name} onChange={e => setS({ ...s, name: e.target.value })} /></Field>
        <Field label="Цена, ₽"><input type="number" inputMode="numeric" value={s.price || ''} onChange={e => setS({ ...s, price: +e.target.value })} /></Field>
        <Field label="Длительность, минут"><input type="number" inputMode="numeric" value={s.duration || ''} onChange={e => setS({ ...s, duration: +e.target.value })} /></Field>
      </div>
      {service && <button className="btn danger" onClick={async () => { if (ask('Удалить услугу из прайса? Старые записи не изменятся.')) { await db.services.delete(service.id); close(null) } }}>Удалить услугу</button>}
    </SheetFrame>
  )
}
