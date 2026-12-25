import { useState } from 'react'
import { db, type Client, type Recall as Pause } from './db'
import { addDays, addMonths, chatLink, CORRECTION, dueText, fmtDate, readTerms, recallList, recallText, today, type RecallRow, type Terms } from './logic'
import { Card, ClientCard, Page } from './screens'
import { Field, SheetFrame, useData, useSheet } from './ui'

// Сроки — настройка приложения; хранятся рядом с PIN и попадают в резервную копию
export function getTerms(): Terms {
  try { return readTerms(JSON.parse(localStorage.terms ?? 'null')) } catch { return readTerms(null) }
}
export const setTerms = (t: unknown) => { localStorage.terms = JSON.stringify(readTerms(t)) }

/** Данные берём свежие: карточку могли изменить, пока открыт список */
const mark = (id: number, change: (r: Pause) => Pause | undefined) =>
  db.clients.where('id').equals(id).modify(c => { c.recall = change(c.recall ?? {}) })

/** Число на иконке вкладки: скольких клиентов пора позвать */
export function DueCount() {
  const d = useData()
  const n = new Set(recallList(d.clients, d.visits, getTerms(), today()).rows.map(r => r.c.id)).size
  return n ? <em className="count">{n > 99 ? '99+' : n}</em> : null
}

export function Recall() {
  const d = useData()
  const sheet = useSheet()
  const [open, setOpen] = useState<number>()
  const [, refresh] = useState(0)
  const on = today()
  const { rows, paused } = recallList(d.clients, d.visits, getTerms(), on)
  const undated = d.clients.filter(c => c.procedures?.length && c.procedures.every(p => typeof p === 'string' || !p.date)).length

  const c = open ? d.cmap.get(open) : undefined
  if (c) return <ClientCard c={c} d={d} back="Кого пора позвать" onBack={() => setOpen(undefined)} />

  const section = (title: string, list: RecallRow[]) => list.length > 0 && (
    <Card title={`${title} · ${list.length}`}>
      {list.map(r => <Row key={r.c.id} r={r} on={on} onOpen={() => { setOpen(r.c.id); scrollTo(0, 0) }} />)}
    </Card>
  )
  return (
    <Page title="Кого пора позвать" action={<button className="link" onClick={() => sheet(<TermsForm onSaved={() => refresh(n => n + 1)} />)}>Сроки</button>}>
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
      {undated > 0 && <p className="muted hint top-gap">Клиентов без даты процедуры: {undated}. Срок для них посчитать нельзя, укажите дату в карточке («Изменить»).</p>}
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
      <button className="btn" onClick={() => put(addDays(today(), 7))}>На неделю</button>
      <button className="btn" onClick={() => put(addMonths(today(), 1))}>На месяц</button>
      <button className="btn ghost" onClick={() => put('')}>Больше не звать</button>
      <p className="muted hint top-gap">Вернуть клиента можно в любой момент, внизу списка в разделе «Отложены».</p>
    </SheetFrame>
  )
}

function TermsForm({ onSaved }: { onSaved: () => void }) {
  const close = useSheet()
  const [t, setT] = useState(getTerms)
  const input = (name: string, k: 'days' | 'months') => (
    <input type="number" inputMode="numeric" min={0} placeholder="не звать" value={t[name][k] || ''}
      onChange={e => setT({ ...t, [name]: { ...t[name], [k]: Math.min(999, Math.max(0, Math.round(+e.target.value) || 0)) } })} />
  )
  const save = () => { setTerms(t); onSaved(); close(null) }
  return (
    <SheetFrame title="Сроки" onSave={save}>
      <p className="muted">Через сколько после процедуры звать клиента. Если звать не нужно, оставьте поле пустым.</p>
      {Object.keys(t).map(name => (
        <section key={name}>
          <h2>{name}</h2>
          <div className="group">
            {CORRECTION[name] && <Field label="Коррекция, через сколько дней">{input(name, 'days')}</Field>}
            <Field label="Повтор, через сколько месяцев">{input(name, 'months')}</Field>
          </div>
        </section>
      ))}
      <button className="btn" onClick={save}>Сохранить сроки</button>
    </SheetFrame>
  )
}
