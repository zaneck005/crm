import { useEffect, useState } from 'react'
import { drawCard } from './card'
import { db, procsOf, type Client, type Proc, type Remind } from './db'
import { addDays, addMonths, agoText, cardKind, cardText, chatLink, expectText, firstName, fmtDate, lastProcs, patchLast, recallList, REMIND, remindDate, REPEAT_MONTHS, today, type CardKind, type RecallGroup } from './logic'
import type { RecImage } from './rec'
import { Card, ClientCard, Page } from './screens'
import { copyToChat, Field, Icons, Seg, SentNote, shareImage, SheetFrame, useData, useSheet, type Data } from './ui'

/** Выбор срока; на телефоне открывается всплывающим меню. «Выбрать дату» показывает рядом поле с датой */
export function RemindSelect({ value, onChange }: { value?: Remind; onChange: (r?: Remind) => void }) {
  const exact = !!value && !(value in REMIND)
  const pick = (v: string) => onChange(v === '?' ? undefined : v === 'date' ? remindDate(today(), '1m') as Remind : v as Remind)
  return (
    <>
      <select aria-label="Когда ждём снова" value={exact ? 'date' : value ?? '?'} onChange={e => pick(e.target.value)}>
        <option value="?">Не выбрано</option>
        {Object.entries(REMIND).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
        <option value="date">Выбрать дату</option>
        <option value="">Не напоминать</option>
      </select>
      {exact && <input className="remind-date" type="date" aria-label="Дата напоминания" min={today()} value={value} onChange={e => { if (e.target.value) onChange(e.target.value as Remind) }} />}
    </>
  )
}

type Last = Proc & { date: string }
const byDate = (a: Last, b: Last) => b.date.localeCompare(a.date)
/** Данные берём свежие: карточку могли изменить, пока открыт список */
const patch = (id: number, p: Proc, change: Partial<Pick<Proc, 'remind' | 'reminded' | 'later'>>) =>
  db.clients.where('id').equals(id).modify(c => { c.procedures = patchLast(procsOf(c), p, change) })

const later = (p: Proc) => (p.later && p.later > today() ? ' · отложено до ' + fmtDate(p.later) : '')

/** Напоминания в карточке клиента: по последнему приёму каждой процедуры */
export function Reminders({ c }: { c: Client }) {
  const list = lastProcs(procsOf(c)).sort(byDate)
  if (!list.length) return null
  return (
    <section>
      <h2>Когда ждём снова</h2>
      <div className="group">
        {list.map(p => (
          <Field key={p.name} label={`${p.name} ${fmtDate(p.date)}${p.remind ? ' · ждём ' + fmtDate(remindDate(p.date, p.remind)) : ''}${later(p)}`}>
            <RemindSelect value={p.remind} onChange={remind => patch(c.id, p, { remind, later: undefined, reminded: undefined })} />
          </Field>
        ))}
      </div>
    </section>
  )
}

/** Число на иконке вкладки: скольких клиентов администратор просил напомнить и ещё не напомнил */
export function DueCount() {
  const d = useData()
  const n = recallList(d.clients, d.visits, today()).rows.filter(r => r.group === 'asked').length
  return n ? <em className="count">{n > 99 ? '99+' : n}</em> : null
}

const GROUPS: [RecallGroup, string][] = [['asked', 'Пора напомнить'], ['long', 'Давно не были'], ['reminded', 'Уже напомнили']]

export function Recall() {
  const d = useData()
  const [open, setOpen] = useState<number>()
  const [card, setCard] = useState(false) // из списка процедур открыли всю карточку
  const [showUnset, setShowUnset] = useState(false)
  const on = today()
  const { rows, unset } = recallList(d.clients, d.visits, on)

  const c = open ? d.cmap.get(open) : undefined
  const show = (id: number | undefined, full = false) => { setOpen(id); setCard(full); scrollTo(0, 0) }
  if (c && card) return <ClientCard c={c} d={d} back="Назад" onBack={() => show(c.id)} />
  if (c) return <ClientProcs c={c} d={d} on={on} onBack={() => show(undefined)} onCard={() => show(c.id, true)} />

  return (
    <Page title="Кого пора позвать">
      {!rows.length && <div className="card"><div className="empty">Сейчас звать никого не нужно. Когда придёт время, клиент появится здесь сам.</div></div>}
      {GROUPS.map(([g, title]) => {
        const list = rows.filter(r => r.group === g)
        return list.length > 0 && (
          <Card key={g} title={`${title} · ${list.length}`}>
            {list.map(r => (
              <div className="item" key={r.c.id} role="button" tabIndex={0} onClick={() => show(r.c.id)}>
                <div className="grow">
                  <b>{r.c.name}</b>
                  {r.items.map(p => (
                    <div key={p.name}>
                      <small>{p.name}, {g === 'reminded' ? 'напомнили ' + fmtDate(p.reminded!) : agoText(p.date, on)}</small>
                      {p.due && <small className="due">{expectText(p.due, on)}</small>}
                    </div>
                  ))}
                </div>
                <span className="chev">›</span>
              </div>
            ))}
          </Card>
        )
      })}
      {unset.length > 0 && <>
        <button className="link" aria-expanded={showUnset} onClick={() => setShowUnset(!showUnset)}>Дата не указана: {unset.length} {showUnset ? '▴' : '▾'}</button>
        {showUnset && <Card>
          {unset.map(x => (
            <div className="item" key={x.id} role="button" tabIndex={0} onClick={() => show(x.id, true)}>
              <div className="grow"><b>{x.name}</b><small>{lastProcs(procsOf(x)).filter(p => p.remind === undefined).map(p => `${p.name} ${fmtDate(p.date)}`).join(', ') || 'нет даты процедуры, укажите её в «Изменить»'}</small></div>
              <span className="chev">›</span>
            </div>
          ))}
        </Card>}
      </>}
    </Page>
  )
}

/** Процедуры клиента: у каждой «Напомнить» и «Отложить»; те, по которым пора, — сверху */
function ClientProcs({ c, d, on, onBack, onCard }: { c: Client; d: Data; on: string; onBack: () => void; onCard: () => void }) {
  const sheet = useSheet()
  const now = recallList([c], d.visits, on).rows.flatMap(r => r.items.map(p => p.name))
  const list = lastProcs(procsOf(c)).sort((a, b) => +now.includes(b.name) - +now.includes(a.name) || byDate(a, b))
  const when = (p: Last) => (p.remind ? expectText(remindDate(p.date, p.remind), on) : p.remind === '' ? 'не напоминать' : '')
  return (
    <>
      <button className="link" onClick={onBack}>‹ Кого пора позвать</button>
      <Page title={c.name} action={<button className="link" onClick={onCard}>Карточка</button>}>
        <div className="card">
          {list.map(p => (
            <div className="recall" key={p.name}>
              <div className="grow">
                <b>{p.name}</b>
                <small>{fmtDate(p.date)}, {agoText(p.date, on)}</small>
                {(when(p) || later(p)) && <small className="due">{(when(p) + later(p)).replace(/^ · /, '')}</small>}
                {p.reminded && <small className="wrote">Напомнили {fmtDate(p.reminded)}</small>}
              </div>
              <div className="recall-do">
                <button className="btn small" onClick={() => sheet(<RemindSheet c={c} p={p} />)}>{p.reminded && addMonths(p.reminded, REPEAT_MONTHS) > on ? 'Ещё раз' : 'Напомнить'}</button>
                <button className="btn ghost small" onClick={() => sheet(<LaterSheet c={c} p={p} />)}>Отложить</button>
              </div>
              {p.reminded && <button className="link undo" onClick={() => patch(c.id, p, { reminded: undefined })}>Не отправили? Убрать отметку</button>}
            </div>
          ))}
        </div>
      </Page>
    </>
  )
}

/** Открытка с именем и текст к ней. Отметка «напомнили» ставится, когда открыли чат или отправили через «Поделиться» */
function RemindSheet({ c, p }: { c: Client; p: Last }) {
  const [kind, setKind] = useState<CardKind>(() => cardKind(p, today()))
  const [name, setName] = useState(() => firstName(c.name))
  const [own, setOwn] = useState<string | null>(null) // null — текст не правили
  const [img, setImg] = useState<RecImage | null>(null)
  const [sent, setSent] = useState<{ app: string; url: string; copied: boolean } | null>(null)
  const [err, setErr] = useState('')
  const text = own ?? cardText(kind, name)

  // открытка готовится заранее: iOS разрешает копирование и «Поделиться» только сразу по нажатию
  useEffect(() => {
    let live = true
    setImg(null); setErr(''); setSent(null)
    const t = setTimeout(() => drawCard(kind, name).then(
      x => { if (live) setImg(x) }, () => { if (live) setErr('Не получилось подготовить открытку. Закройте и откройте приложение ещё раз.') }), 200)
    return () => { live = false; clearTimeout(t) }
  }, [kind, name])

  const done = () => patch(c.id, p, { reminded: today() })
  async function toChat(app: string, url: string) {
    const copied = await copyToChat(url, img!.png)
    setSent({ app, url, copied })
    if (copied) await done()
  }
  const wa = chatLink('wa', c.phone, text), tg = chatLink('tg', c.phone, text)
  return (
    <SheetFrame title="Напомнить" back="Закрыть">
      <div className="who"><b>{c.name}</b><small>{p.name} {fmtDate(p.date)}</small></div>
      <Seg value={kind} onChange={setKind} options={[['correction', 'Коррекция'], ['long', 'Давно не виделись']]} />
      {err && <div className="alert">{err}</div>}
      <div className="card-view">{img && <img src={img.jpeg} alt="Открытка для клиента" />}</div>
      <div className="group">
        <Field label="Имя на открытке"><input value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Текст к открытке"><textarea rows={kind === 'long' ? 7 : 3} value={text} onChange={e => setOwn(e.target.value)} /></Field>
      </div>
      {wa && tg ? <>
        <div className="actions two">
          <button className="wa" disabled={!img} onClick={() => toChat('WhatsApp', wa)}>{Icons.chat}WhatsApp</button>
          <button className="tg" disabled={!img} onClick={() => toChat('Telegram', tg)}>{Icons.plane}Telegram</button>
        </div>
        <p className="muted hint top-gap">Откроется чат клиента с готовым текстом, а открытка уже скопирована: вставьте её и отправьте.</p>
      </> : <p className="muted hint">Чтобы отправить по номеру, укажите полный телефон клиента в его карточке.</p>}
      {sent && <SentNote sent={sent} />}
      <button className="btn ghost" disabled={!img} onClick={async () => { if (await shareImage('Напоминание', img!.jpeg)) await done() }}>Поделиться открыткой</button>
    </SheetFrame>
  )
}

function LaterSheet({ c, p }: { c: Client; p: Last }) {
  const close = useSheet()
  const [date, setDate] = useState('')
  const put = async (change: Partial<Proc>) => { await patch(c.id, p, change); close(null) }
  return (
    <SheetFrame title="Отложить">
      <div className="who"><b>{c.name}</b><small>{p.name} {fmtDate(p.date)}</small></div>
      {(Object.keys(REMIND) as (keyof typeof REMIND)[]).map(k => (
        <button key={k} className="btn" onClick={() => put({ later: remindDate(today(), k) })}>{REMIND[k][0].replace('Через', 'На')}</button>
      ))}
      <div className="group top-gap">
        <Field label="До конкретной даты"><input type="date" min={addDays(today(), 1)} value={date} onChange={e => setDate(e.target.value)} /></Field>
        {date > today() && <button className="link pad" onClick={() => put({ later: date })}>Отложить до {fmtDate(date)}</button>}
      </div>
      <button className="btn ghost" onClick={() => put({ remind: '', later: undefined })}>Больше не звать</button>
      <p className="muted hint top-gap">Передумаете, поменяйте дату в карточке клиента, в разделе «Когда ждём снова».</p>
    </SheetFrame>
  )
}
