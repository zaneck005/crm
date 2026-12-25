import { useState } from 'react'
import { db, procsOf, type Client, type Proc, type Recall as Pause, type Remind } from './db'
import { chatLink, dueText, fmtDate, lastProcs, recallList, recallText, REMIND, remindDate, setRemind, today, type RecallRow } from './logic'
import { Card, ClientCard, Page } from './screens'
import { Field, SheetFrame, useData, useSheet } from './ui'

/** Выбор срока; на телефоне открывается всплывающим меню. «Выбрать дату» показывает рядом поле с датой */
export function RemindSelect({ value, onChange }: { value?: Remind; onChange: (r?: Remind) => void }) {
  const exact = !!value && !(value in REMIND)
  const pick = (v: string) => onChange(v === '?' ? undefined : v === 'date' ? remindDate(today(), '1m') as Remind : v as Remind)
  return (
    <>
      <select aria-label="Срок напоминания" value={exact ? 'date' : value ?? '?'} onChange={e => pick(e.target.value)}>
        <option value="?">Не выбрано</option>
        {Object.entries(REMIND).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
        <option value="date">Выбрать дату</option>
        <option value="">Не напоминать</option>
      </select>
      {exact && <input className="remind-date" type="date" aria-label="Дата напоминания" min={today()} value={value} onChange={e => { if (e.target.value) onChange(e.target.value as Remind) }} />}
    </>
  )
}

/** Напоминания в карточке клиента: по последнему приёму каждой процедуры */
export function Reminders({ c }: { c: Client }) {
  const list = lastProcs(procsOf(c)).sort((a, b) => b.date.localeCompare(a.date))
  if (!list.length) return null
  const set = (p: Proc, r?: Remind) => db.clients.where('id').equals(c.id).modify(x => {
    x.procedures = setRemind(procsOf(x), p, r)
    if (r) x.recall = undefined // срок выбрали заново — прежнее «Отложить» больше не действует
  })
  return (
    <section>
      <h2>Когда позвать снова</h2>
      <div className="group">
        {list.map(p => (
          <Field key={p.name} label={`${p.name} ${fmtDate(p.date)}${p.remind ? ' · позвать ' + fmtDate(remindDate(p.date, p.remind)) : ''}`}>
            <RemindSelect value={p.remind} onChange={r => set(p, r)} />
          </Field>
        ))}
      </div>
    </section>
  )
}

/** Данные берём свежие: карточку могли изменить, пока открыт список */
const mark = (id: number, change: (r: Pause) => Pause | undefined) =>
  db.clients.where('id').equals(id).modify(c => { c.recall = change(c.recall ?? {}) })

/** Число на иконке вкладки: скольких клиентов пора позвать */
export function DueCount() {
  const d = useData()
  const n = new Set(recallList(d.clients, d.visits, today()).rows.map(r => r.c.id)).size
  return n ? <em className="count">{n > 99 ? '99+' : n}</em> : null
}

export function Recall() {
  const d = useData()
  const [open, setOpen] = useState<number>()
  const [showUnset, setShowUnset] = useState(false)
  const on = today()
  const { rows, paused, unset } = recallList(d.clients, d.visits, on)

  const c = open ? d.cmap.get(open) : undefined
  if (c) return <ClientCard c={c} d={d} back="Кого пора позвать" onBack={() => setOpen(undefined)} />

  const show = (id: number) => { setOpen(id); scrollTo(0, 0) }
  const section = (title: string, list: RecallRow[]) => list.length > 0 && (
    <Card title={`${title} · ${list.length}`}>
      {list.map(r => <Row key={r.c.id} r={r} on={on} onOpen={() => show(r.c.id)} />)}
    </Card>
  )
  return (
    <Page title="Кого пора позвать">
      {!rows.length && <div className="card"><div className="empty">Сейчас звать никого не нужно. Когда у клиента подойдёт срок, он появится здесь сам.</div></div>}
      {section('Коррекция', rows.filter(r => r.kind === 'correction'))}
      {section('Повторная процедура', rows.filter(r => r.kind === 'repeat'))}
      {paused.length > 0 && (
        <Card title="Отложены">
          {paused.map(x => (
            <div className="item" key={x.id}>
              <div className="grow"><b>{x.name}</b><small>{x.recall?.until ? 'до ' + fmtDate(x.recall.until) : 'насовсем'}</small></div>
              <button className="btn ghost small" onClick={() => mark(x.id, r => ({ wrote: r.wrote }))}>Вернуть</button>
            </div>
          ))}
        </Card>
      )}
      {unset.length > 0 && <>
        <button className="link" aria-expanded={showUnset} onClick={() => setShowUnset(!showUnset)}>Срок не выбран: {unset.length} {showUnset ? '▴' : '▾'}</button>
        {showUnset && <Card>
          {unset.map(x => (
            <div className="item" key={x.id} role="button" tabIndex={0} onClick={() => show(x.id)}>
              <div className="grow"><b>{x.name}</b><small>{lastProcs(procsOf(x)).filter(p => p.remind === undefined).map(p => `${p.name} ${fmtDate(p.date)}`).join(', ') || 'нет даты процедуры, укажите её в «Изменить»'}</small></div>
              <span className="chev">›</span>
            </div>
          ))}
        </Card>}
      </>}
    </Page>
  )
}

function Row({ r, on, onOpen }: { r: RecallRow; on: string; onOpen: () => void }) {
  const sheet = useSheet()
  const chat = chatLink('wa', r.c.phone)
  return (
    <div className="recall">
      <div className="recall-who" role="button" tabIndex={0} onClick={onOpen}>
        <div className="grow">
          <b>{r.c.name}</b>
          {r.items.map(x => <small key={x.name}>{x.name} {fmtDate(x.last)}, {dueText(x.due, on)}</small>)}
          {r.wrote && <small className="wrote">Написали {fmtDate(r.wrote)}</small>}
        </div>
        <span className="chev">›</span>
      </div>
      <div className="recall-do">
        {chat
          ? <a className="btn small" href={chat + '?text=' + encodeURIComponent(recallText(r.kind, r.c.name))} target="_blank" rel="noreferrer"
              onClick={() => mark(r.c.id, x => ({ ...x, wrote: today() }))}>Написать</a>
          : <button className="btn small none" onClick={onOpen}>Нет телефона</button>}
        <button className="btn ghost small" onClick={() => sheet(<PauseSheet c={r.c} />)}>Отложить</button>
      </div>
    </div>
  )
}

function PauseSheet({ c }: { c: Client }) {
  const close = useSheet()
  const put = async (until: string) => { await mark(c.id, r => ({ ...r, put: today(), until })); close(null) }
  return (
    <SheetFrame title="Отложить">
      <div className="who"><b>{c.name}</b></div>
      {(Object.keys(REMIND) as (keyof typeof REMIND)[]).map(k => (
        <button key={k} className="btn" onClick={() => put(remindDate(today(), k))}>{REMIND[k][0].replace('Через', 'На')}</button>
      ))}
      <button className="btn ghost" onClick={() => put('')}>Больше не звать</button>
      <p className="muted hint top-gap">Вернуть клиента можно в любой момент, внизу списка в разделе «Отложены».</p>
    </SheetFrame>
  )
}
