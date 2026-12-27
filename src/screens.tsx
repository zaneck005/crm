import { useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, procLabel, procsOf, type Cert, type Client, type Consent, type Proc, type Visit } from './db'
import {
  addDays, APP, certInfo, clientHistory, consentGap, consentState, recKinds, certProblem, fmtDate, fmtDay, fmtLong, fmtPhone, matchClient, noSum, visitsLabel,
  addMonths, dayRevenue, iso, total, nextCertNumber, normCert, parseBackup, photoOwner, today, type Backup, type CertState,
} from './logic'
import { AppointmentForm, CertForm, ClientForm, ConsentForm, ConsentPaste, askDelete, MyPhone, RecSend, RecSheet, saveConsent, ServiceForm, VisitEdit, VisitForm } from './forms'
import { isPhotosFile, Photos, photosFile, restorePhotos } from './photos'
import { connect, deleteLinks, getServer, serverName, setServer } from './server'
import { AddBtn, CERT, Field, Icons, money, Search, Seg, SheetFrame, STATUS, useData, useNav, useSheet, type Data } from './ui'

/** Вкладка «Сертификаты» пока убрана. Чтобы вернуть её — true: сами сертификаты хранятся и попадают в резервную копию */
export const SHOW_CERTS = false

const Page = ({ title, sub, action, children }: { title: string; sub?: string; action?: ReactNode; children: ReactNode }) => (
  <>
    <header className="top"><div><h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div>{action}</header>
    {children}
  </>
)
const Card = ({ title, empty, children }: { title?: string; empty?: string; children: ReactNode[] | ReactNode }) => (
  <section>
    {title && <h2>{title}</h2>}
    <div className="card">{Array.isArray(children) && !children.length ? <div className="empty">{empty ?? 'Пусто'}</div> : children}</div>
  </section>
)
const byTime = (a: Visit, b: Visit) => (a.date + a.time).localeCompare(b.date + b.time)

function VisitRow({ v, d, dateLabel, onCame }: { v: Visit; d: Data; dateLabel?: string; onCame?: () => void }) {
  const sheet = useSheet()
  return (
    <div className="item" role="button" tabIndex={0} onClick={() => sheet(<VisitForm visit={v} />)}>
      <div className="time">{dateLabel && <small>{dateLabel}</small>}{v.time}</div>
      <div className="grow">
        <b>{d.cmap.get(v.clientId)?.name ?? 'Клиент удалён'}</b>
        <small>{v.service || 'Без услуги'}{v.payment === 'cert' && ` · сертификат ${v.certNumber}`}</small>
        {v.preps.length > 0 && <small>{v.preps.join(', ')}</small>}
      </div>
      {onCame && v.status === 'booked'
        ? <button className="btn small" onClick={e => { e.stopPropagation(); onCame() }}>Пришла</button>
        : <span className={'badge ' + v.status}>{STATUS[v.status]}</span>}
    </div>
  )
}

function CertRow({ c, d }: { c: Cert; d: Data }) {
  const sheet = useSheet()
  const { state } = certInfo(c, d.visits)
  return (
    <div className="item" role="button" tabIndex={0} onClick={() => sheet(<CertForm cert={c} />)}>
      <div className="grow">
        <b>№ {c.number} · {c.owner}</b>
        <small>{[c.service, money(c.amount), 'до ' + fmtDate(c.expires)].filter(Boolean).join(' · ')}</small>
      </div>
      <span className={'badge ' + state}>{CERT[state]}</span>
    </div>
  )
}

function CertCheck({ d }: { d: Data }) {
  const sheet = useSheet()
  const [q, setQ] = useState('')
  const [num, setNum] = useState('')
  const cert = d.certs.find(c => c.number === num)
  const problem = num && certProblem(cert, num, d.visits, d.clients, today())

  function book(c: Cert) {
    const owner = c.phone ? d.clients.find(x => x.phone === c.phone) : undefined
    sheet(<VisitForm
      preset={{ payment: 'cert', certNumber: c.number, service: c.service, price: c.amount, clientId: owner?.id ?? 0 }}
      newClient={owner ? undefined : { name: c.owner, phone: c.phone }} />)
  }

  return (
    <section className="check">
      <form onSubmit={e => { e.preventDefault(); setNum(normCert(q)) }}>
        <input className="big" placeholder="Проверить сертификат" inputMode="numeric" value={q} onChange={e => { setQ(e.target.value); setNum('') }} />
        <button className="btn auto">Проверить</button>
      </form>
      {num && !cert && <div className="alert">{problem}</div>}
      {cert && (
        <div className="card pad-all">
          <div className="between"><b>№ {cert.number}</b><span className={'badge ' + certInfo(cert, d.visits).state}>{CERT[certInfo(cert, d.visits).state]}</span></div>
          <p className="muted">{cert.owner}{cert.phone && ' · ' + fmtPhone(cert.phone)}<br />{[cert.service, money(cert.amount)].filter(Boolean).join(' · ')} · до {fmtDate(cert.expires)}</p>
          {problem ? <div className="alert">{problem}</div> : <button className="btn" onClick={() => book(cert)}>Записать по сертификату</button>}
        </div>
      )}
    </section>
  )
}

// ================= Выручка =================
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const num = (n: number) => n.toLocaleString('ru-RU')

/** Сколько фото добавлено после последней копии фото */
const useNewPhotos = () => useLiveQuery(() => db.photos.where('at').above(localStorage.lastPhotoBackup ?? '').count(), []) ?? 0

/** Пора сохранить копию. Видно на обеих главных вкладках: приложение открывается на «Клиентах» */
function BackupWarn({ d }: { d: Data }) {
  const t = today()
  const last = localStorage.lastBackup as string | undefined
  const needPhotos = useNewPhotos() > 0 && (!localStorage.lastPhotoBackup || addDays(iso(new Date(localStorage.lastPhotoBackup)), 7) < t)
  const needBackup = d.clients.length > 0 && (!last || addDays(last, 7) < t)
  return (
    <>
      {needBackup && <div className="warn">Резервную копию {last ? `не сохраняли с ${fmtDate(last)}` : 'ещё не сохраняли'}. Ещё → Сохранить копию.</div>}
      {needPhotos && <div className="warn">Есть фото клиентов, которых нет в копии. Ещё → Сохранить копию фото.</div>}
    </>
  )
}

export function Calendar() {
  const d = useData()
  const sheet = useSheet()
  const t = today()
  const { month: ym, setMonth: setYm } = useNav()
  const rev = dayRevenue(d.clients)
  const [y, m] = ym.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)
  const sumOf = (day: string) => total((rev.get(day) ?? []).map(x => x.sum))
  const go = (n: number) => setYm(addMonths(ym + '-01', n).slice(0, 7))

  return (
    <Page title="Выручка">
      <BackupWarn d={d} />
      <div className="between">
        <button className="link" aria-label="Прошлый месяц" onClick={() => go(-1)}>‹ Назад</button>
        <b className="month">{first.toLocaleDateString('ru-RU', { month: 'long' })} {y}</b>
        <button className="link" aria-label="Следующий месяц" onClick={() => go(1)}>Вперёд ›</button>
      </div>
      <div className="cal">
        {WD.map(w => <div className="wd" key={w}>{w}</div>)}
        {Array.from({ length: (first.getDay() + 6) % 7 }, (_, i) => <div key={'e' + i} />)}
        {days.map(day => {
          const s = sumOf(day)
          return (
            <button key={day} className={(s ? 'has ' : '') + (day === t ? 'now' : '')}
              onClick={() => sheet(<DaySheet date={day} rows={rev.get(day) ?? []} />)}>
              {+day.slice(8)}{s > 0 && <small className={s >= 100000 ? 'long' : ''}>{num(s)}</small>}
            </button>
          )
        })}
      </div>
      <Card title="Итого за месяц"><div className="stat">{money(total(days.map(sumOf)))}</div></Card>
    </Page>
  )
}

function DaySheet({ date, rows }: { date: string; rows: { c: Client; sum: number }[] }) {
  const nav = useNav()
  return (
    <SheetFrame title={fmtDay(date)} back="Закрыть">
      <Card empty="В этот день сумм нет">
        {rows.map(({ c, sum }) => (
          <div className="item" key={c.id} role="button" tabIndex={0} onClick={() => nav.openClient(c.id, true)}>
            <div className="grow"><b>{c.name}</b><small>{fmtPhone(c.phone)}</small></div>
            <b>{money(sum)}</b>
            <span className="chev">›</span>
          </div>
        ))}
      </Card>
      {rows.length > 0 && <Card title="Итого за день"><div className="stat">{money(total(rows.map(x => x.sum)))}</div></Card>}
    </SheetFrame>
  )
}

// ================= Клиенты =================
const lastVisitOf = (c: Client) => clientHistory(procsOf(c), [], c.payments).find(x => x.date)
const CONSENT = { signed: 'Согласие подписано', skip: '', sent: 'Согласие отправлено, ждём ответа', none: 'Нет согласия' } as const

/** Телефон в строке виден только при поиске: по нему ищут и отличают тёзок */
function ClientRow({ c, photos, showPhone, onOpen }: { c: Client; photos: boolean; showPhone: boolean; onOpen: () => void }) {
  const history = clientHistory(procsOf(c), [], c.payments) // приёмы без даты — в конце, одной группой
  const last = history[0]
  const state = consentState(c.consents, last?.date ? last : undefined)
  const consent = state === 'skip' ? undefined : state // согласие не нужно — отметки нет
  // часть согласий на этот приём подписана — уточняем, на какую процедуру не хватает
  const gap = consent === 'none' ? consentGap(c.consents, last) : undefined
  const which = gap && (gap.other.length || gap.missing.length < new Set(last.procs.map(p => p.name)).size) ? ': ' + gap.missing.join(', ') : ''
  // что нужно сделать — одним блоком внизу строки
  const todo = [consent && consent !== 'signed' && CONSENT[consent] + which, last?.date && noSum(last.procs, last.sum) && 'Не указана сумма'].filter(Boolean).join(' · ')
  return (
    <div className="item" role="button" tabIndex={0} onClick={onOpen}>
      <div className="grow">
        <b>{c.name}</b>
        {showPhone && c.phone && <small>{fmtPhone(c.phone)}</small>}
        <small>{!last ? 'Визитов ещё не было' : last.date ? `${last.date > today() ? 'Визит' : 'Последний визит'}: ${fmtLong(last.date)}` : 'Дата визита не указана'}</small>
        {last && <small>{last.procs.map(procLabel).join(', ') || 'Процедура не указана'}</small>}
        {(last?.date || photos) && (
          <small>
            {last?.date && visitsLabel(history.length)}
            {photos && <span className="has-photo" role="img" aria-label="Есть фото">{Icons.camera}</span>}
          </small>
        )}
        {todo && <small className="todo">{todo}</small>}
      </div>
      {c.contra && <span className="badge red">!</span>}
      {/* без приёмов отметки нет, но место остаётся: отметки стоят ровным столбцом */}
      <span className={'mark' + (consent === 'signed' ? ' yes' : consent ? ' no' : '')} {...(consent && { role: 'img', 'aria-label': CONSENT[consent] })}>
        {consent && (consent === 'signed' ? Icons.check : Icons.cross)}
      </span>
      <span className="chev">›</span>
    </div>
  )
}

export function Clients() {
  const d = useData()
  const sheet = useSheet()
  const [q, setQ] = useState('')
  const nav = useNav()
  const listY = useRef(0)
  const withPhotos = new Set(useLiveQuery(() => db.photos.orderBy('clientId').uniqueKeys(), []))
  const c = nav.client ? d.cmap.get(nav.client) : undefined
  // карточка открывается с начала, а список — на том же месте, где его оставили
  useLayoutEffect(() => { scrollTo(0, c ? 0 : listY.current) }, [c?.id])
  const open = (id: number) => { listY.current = scrollY; nav.openClient(id) }
  if (c) return <ClientCard key={c.id} c={c} d={d} onBack={nav.back} backTo={nav.fromCalendar ? 'Выручка' : 'Клиенты'} />

  const list = q.trim() ? d.clients.filter(x => matchClient(x, q)) : d.clients
  return (
    <Page title="Клиенты" action={<AddBtn onClick={() => sheet(<ClientForm onAdded={id => { setQ(''); open(id) }} />)} />}>
      <BackupWarn d={d} />
      <Search value={q} onChange={setQ} placeholder="Имя или телефон" />
      <Card empty={d.clients.length ? 'Никого не нашлось' : 'Клиентов пока нет — нажмите +'}>
        {list.map(x => <ClientRow key={x.id} c={x} photos={withPhotos.has(x.id)} showPhone={!!q.trim()} onOpen={() => open(x.id)} />)}
      </Card>
    </Page>
  )
}

function ClientCard({ c, d, onBack, backTo }: { c: Client; d: Data; onBack: () => void; backTo: string }) {
  const sheet = useSheet()
  const history = d.visits.filter(v => v.clientId === c.id).sort(byTime).reverse()
  const used = new Set(history.map(v => v.certNumber).filter(Boolean))
  const certs = d.certs.filter(x => (c.phone && x.phone === c.phone) || used.has(x.number))
  const spent = total(Object.values(c.payments ?? {}))
  const lastVisit = lastVisitOf(c)
  const kv = (k: string, v: string) => v && <div className="kv"><span>{k}</span><span>{v}</span></div>

  return (
    <>
      <button className="link" onClick={onBack}>‹ {backTo}</button>
      <Page title={c.name} action={<button className="link" onClick={() => sheet(<ClientForm client={c} />)}>Изменить</button>}>
        {c.contra && <div className="alert pre"><b>Противопоказания и аллергии</b><br />{c.contra}</div>}
        <div className="actions">
          <a className={c.phone ? '' : 'off'} href={c.phone ? 'tel:+' + c.phone : undefined}>{Icons.phone}Позвонить</a>
          <a className={'wa' + (c.phone ? '' : ' off')} href={c.phone ? 'https://wa.me/' + c.phone : undefined} target="_blank" rel="noreferrer">{Icons.chat}WhatsApp</a>
          <a className={'tg' + (c.phone ? '' : ' off')} href={c.phone ? 'https://t.me/+' + c.phone : undefined} target="_blank" rel="noreferrer">{Icons.plane}Telegram</a>
          <a className={'mx' + (c.max || c.phone ? '' : ' off')} href={c.max || 'https://web.max.ru/'} target="_blank" rel="noreferrer"
            onClick={() => { if (!c.max) navigator.clipboard?.writeText('+' + c.phone).catch(() => {}) }}>{Icons.max}MAX</a>
          <button className="wide" onClick={() => sheet(<HistorySheet c={c} visits={history} />)}>{Icons.visits}История приёмов</button>
        </div>
        {!c.max && c.phone && <p className="muted hint">MAX: номер скопируется — вставьте его в поиск. Или добавьте ссылку на профиль в «Изменить».</p>}
        <button className="btn big" onClick={() => sheet(<AppointmentForm client={c} />)}>{Icons.plus}Новый приём</button>
        <Consents c={c} last={lastVisit} />
        {lastVisit && lastVisit.procs.length > 0 && (
          <section>
            <h2>Рекомендация после процедуры</h2>
            {recKinds(lastVisit.procs).length
              ? <RecSend key={c.id + lastVisit.date} procs={lastVisit.procs} phone={c.phone} />
              : <p className="muted hint top-gap">Чтобы отправить рекомендацию, укажите препарат: «Изменить приём» ниже.</p>}
          </section>
        )}
        <Photos key={c.id} c={c} />
        {lastVisit && (
          <Card title={'Последний приём · ' + fmtDate(lastVisit.date)}>
            {lastVisit.procs.map((p, i) => <div className="kv" key={i}><span>{p.name}</span><span>{p.prep || '—'}</span></div>)}
            {lastVisit.sum > 0 && <div className="kv"><span>Стоимость</span><b>{money(lastVisit.sum)}</b></div>}
            <div className="pad"><button className="link" onClick={() => sheet(<VisitEdit client={c} date={lastVisit.date} />)}>Изменить приём</button></div>
          </Card>
        )}
        <div className="card top-gap">
          {kv('Телефон', fmtPhone(c.phone))}
          {kv('Потрачено за всё время', spent ? money(spent) : '')}
        </div>
        {history.length > 0 && <Card title="Записи по сертификатам">
          {history.map(v => <VisitRow key={v.id} v={v} d={d} dateLabel={fmtDate(v.date)} />)}
        </Card>}
        {certs.length > 0 && <Card title="Сертификаты">{certs.map(x => <CertRow key={x.id} c={x} d={d} />)}</Card>}
      </Page>
    </>
  )
}

/** last — последний приём: кнопка отправки видна, пока на его процедуры нет подписанного согласия */
function Consents({ c, last }: { c: Client; last?: { date: string; procs: Proc[] } }) {
  const sheet = useSheet()
  const list = c.consents ?? []
  const names = last?.procs.map(p => p.name) ?? []
  const state = consentState(list, last)
  const need = state === 'sent' || state === 'none'
  async function paste() {
    let text = ''
    try { text = await navigator.clipboard.readText() } catch { /* не разрешили — вставят вручную */ }
    const err = text ? await saveConsent(c.id, text) : 'Не получилось взять скопированное. Вставьте сообщение сами.'
    if (err) sheet(<ConsentPaste client={c} text={text} error={err} />)
  }
  const del = async (x: Consent) => {
    if (!window.confirm(`Удалить полученное согласие (${x.proc}, ${fmtDate(x.got!)}) навсегда?`)) return
    const server = getServer()
    if (x.auto && server) try { await deleteLinks(server, [x.code]) } catch (e) { return window.alert('Согласие не удалено. ' + (e as Error).message) }
    // список берём свежий: пока шёл запрос, мог прийти другой ответ
    await db.clients.where('id').equals(c.id).modify(y => { y.consents = (y.consents ?? []).filter(z => z.code !== x.code) })
  }
  const gap = need ? consentGap(list, last!) : undefined
  const skip = () => db.clients.where('id').equals(c.id).modify(y => {
    y.consents = [...(y.consents ?? []), { code: 'skip-' + Date.now(), proc: names.join(', '), sent: today(), day: last!.date, skip: true }]
  })
  const unskip = (x: Consent) => db.clients.where('id').equals(c.id).modify(y => { y.consents = (y.consents ?? []).filter(z => z.code !== x.code) })
  return (
    <section>
      <h2>Согласие на процедуру</h2>
      {list.length > 0 && (
        <div className="card">
          {[...list].reverse().map(x => x.skip ? (
            <div className="consent" key={x.code}>
              <b>{x.proc}</b>
              <div className="between"><span className="muted">Приём {fmtDate(x.day!)}: согласие не нужно</span><button className="link" onClick={() => unskip(x)}>Вернуть</button></div>
            </div>
          ) : (
            <div className="consent" key={x.code}>
              <b>{x.proc}</b>
              <div><span className={'badge' + (x.text ? ' came' : '')}>{x.text ? 'Согласие получено ' + fmtDate(x.got!) : `Отправлено ${fmtDate(x.sent)}, ждём ответа`}</span></div>
              {!x.text && !x.auto && <button className="btn small" onClick={paste}>Вставить согласие</button>}
              <div className="between">
                {x.text && <button className="link" onClick={() => sheet(<ConsentText c={c} x={x} />)}>Показать согласие</button>}
                {x.text && <button className="link danger" onClick={() => del(x)}>Удалить</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {gap && <>
        {gap.other.length > 0
          ? <div className="warn">
              <b>Согласие и приём не совпадают</b><br />Подписано: {gap.other.join(', ')}<br />В приёме {fmtDate(last!.date)}: {[...new Set(names)].join(', ')}<br />
              Если в приёме ошибка, исправьте процедуру. Если всё верно, отправьте новое согласие.
              <button className="btn ghost" onClick={() => sheet(<VisitEdit client={c} date={last!.date} />)}>Исправить приём</button>
            </div>
          : <p className="muted hint top-gap">Нет подписанного согласия на приём {fmtDate(last!.date)}: {gap.missing.join(', ')}.</p>}
        <button className="btn ghost" onClick={() => sheet(<ConsentForm client={c} preset={names} day={last!.date} />)}>Отправить согласие</button>
        <button className="link pad" onClick={skip}>Согласие не нужно или есть на бумаге</button>
      </>}
      {!need && !list.length && <p className="muted hint top-gap">Отправляется вместе с приёмом: нажмите «Новый приём».</p>}
    </section>
  )
}

const ConsentText = ({ c, x }: { c: Client; x: Consent }) => (
  <SheetFrame title="Согласие">
    <div className="who"><b>{c.name}</b><small>Сохранено {fmtDate(x.got!)}</small></div>
    <div className="card pad-all pre">{x.text}</div>
  </SheetFrame>
)

function HistorySheet({ c: initial, visits: initialVisits }: { c: Client; visits: Visit[] }) {
  const sheet = useSheet()
  const d = useData() // свежие данные: после удаления список сразу обновится
  const c = d.cmap.get(initial.id) ?? initial
  const visits = d.clients.length ? d.visits.filter(v => v.clientId === c.id) : initialVisits
  const h = clientHistory(procsOf(c), visits, c.payments)
  const del = async (date: string) => {
    const r = await askDelete(c, date, e => window.alert(e))
    if (r && r !== true) sheet(r)
  }
  return (
    <SheetFrame title={'История: ' + c.name}>
      {!h.length && <div className="empty">Приёмов пока нет</div>}
      {h.map(x => (
        <Card key={x.date} title={x.date ? fmtDate(x.date) : 'Без даты'}>
          {x.procs.map((p, i) => <div className="kv" key={'p' + i}><span>{p.name}</span><span>{p.prep || '—'}</span></div>)}
          {x.visits.map(v => <div className="kv" key={v.id}><span>{v.service || 'Запись'} · {STATUS[v.status]}</span><span>{v.preps.join(', ') || '—'}</span></div>)}
          {x.sum > 0 && <div className="kv"><span>Стоимость за день</span><b>{money(x.sum)}</b></div>}
          {recKinds(x.procs).length > 0 && <div className="pad"><button className="link" onClick={() => sheet(<RecSheet client={c} procs={x.procs} date={x.date} />)}>Отправить рекомендацию</button></div>}
          {(x.procs.length > 0 || x.sum > 0) && <div className="between pad">
            <button className="link" onClick={() => sheet(<VisitEdit client={c} date={x.date} />)}>Изменить приём</button>
            <button className="link danger" onClick={() => del(x.date)}>Удалить этот приём</button>
          </div>}
        </Card>
      ))}
    </SheetFrame>
  )
}

// ================= Сертификаты =================
export function Certs() {
  const d = useData()
  const sheet = useSheet()
  const [f, setF] = useState<CertState | 'all'>('all')
  const [q, setQ] = useState('')
  const s = q.trim().toLowerCase()
  const list = d.certs
    .filter(c => f === 'all' || certInfo(c, d.visits).state === f)
    .filter(c => !s || [c.number, c.owner, c.phone, c.buyer, c.service].some(x => x.toLowerCase().includes(s)))
    .sort((a, b) => b.number.localeCompare(a.number))
  const add = () => sheet(<CertForm number={nextCertNumber(d.certs.map(c => c.number), new Date().getFullYear())} />)

  return (
    <Page title="Сертификаты" action={<AddBtn onClick={add} />}>
      <CertCheck d={d} />
      <Seg value={f} onChange={setF} options={[['all', 'Все'], ['active', 'Действуют'], ['booked', 'Запись'], ['used', 'Исп.'], ['expired', 'Истекли']]} />
      <Search value={q} onChange={setQ} placeholder="Номер, владелец, телефон" />
      <Card empty={d.certs.length ? 'Ничего не нашлось' : 'Сертификатов пока нет — нажмите +'}>
        {list.map(c => <CertRow key={c.id} c={c} d={d} />)}
      </Card>
    </Page>
  )
}

// ================= Ещё =================
export function More() {
  const d = useData()
  const sheet = useSheet()
  return (
    <Page title="Ещё">
      <Card title="Прайс услуг" empty="Услуг пока нет">
        {d.services.map(s => (
          <div className="item" key={s.id} role="button" tabIndex={0} onClick={() => sheet(<ServiceForm service={s} />)}>
            <div className="grow"><b>{s.name}</b><small>{s.duration} мин</small></div>
            <span>{money(s.price)}</span>
          </div>
        ))}
      </Card>
      <button className="link" onClick={() => sheet(<ServiceForm />)}>+ Добавить услугу</button>
      <ConsentSection />
      <BackupSection d={d} />
      <PinSection />
      <Help />
    </Page>
  )
}

/** Куда приходят согласия: на сервер (сами) или в WhatsApp администратора */
function ConsentSection() {
  const [server, setS] = useState(getServer)
  const [url, setUrl] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  async function join() {
    setBusy(true); setMsg('')
    try { const s = await connect(url); setServer(s); setS(s) } catch (e) { setMsg((e as Error).message) }
    setBusy(false)
  }
  return (
    <section>
      <h2>Согласие клиента</h2>
      {server
        ? <div className="card pad-all">Согласия приходят сами через <b>{serverName(server)}</b>. Сохраните резервную копию: без неё новый телефон не подключится к серверу.</div>
        : <>
            <div className="group"><MyPhone /></div>
            <div className="group">
              <Field label="Адрес сервера согласий (если есть)"><input type="url" autoCapitalize="none" autoCorrect="off" placeholder="teloveti.ru" value={url} onChange={e => setUrl(e.target.value)} /></Field>
              {msg && <div className="note">{msg}</div>}
              <button className="link pad" disabled={busy || !url.trim()} onClick={join}>{busy ? 'Подключаем…' : 'Подключить'}</button>
            </div>
          </>}
    </section>
  )
}

async function shareBackup(): Promise<boolean> {
  const data = {
    app: APP, version: 1, exportedAt: new Date().toISOString(),
    clients: await db.clients.toArray(), services: await db.services.toArray(), visits: await db.visits.toArray(), certs: await db.certs.toArray(), recs: await db.recs.toArray(),
    server: getServer() ?? undefined, // с ключом: иначе новый телефон не увидит согласия
  }
  return shareFile(JSON.stringify(data), `kosmetolog-kopiya-${today()}.json`)
}

/** false — пользователь закрыл меню «Поделиться» */
async function shareFile(body: BlobPart, name: string): Promise<boolean> {
  // ponytail: часть версий iOS не делится application/json — тогда тот же файл как text/plain
  const file = [new File([body], name, { type: 'application/json' }), new File([body], name, { type: 'text/plain' })]
    .find(f => navigator.canShare?.({ files: [f] }))
  if (file) {
    try { await navigator.share({ files: [file] }); return true }
    catch (e) { if ((e as Error).name === 'AbortError') return false; throw e }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }))
  a.download = name
  a.click()
  return true
}

function BackupSection({ d }: { d: Data }) {
  const [last, setLast] = useState<string | undefined>(localStorage.lastBackup)
  const [msg, setMsg] = useState('')
  const [preview, setPreview] = useState<Backup | null>(null)
  const [photoMsg, setPhotoMsg] = useState('')
  const [ready, setReady] = useState<{ file: Blob; at: string } | null>(null) // собранная копия фото ждёт нажатия
  const [busy, setBusy] = useState(false)
  const [lostPhotos, setLostPhotos] = useState(0)
  const photos = useLiveQuery(() => db.photos.count(), []) ?? 0
  const lastPhotos = localStorage.lastPhotoBackup as string | undefined

  async function savePhotos() {
    setPhotoMsg(''); setBusy(true)
    let r = ready
    try {
      r ??= { at: new Date().toISOString(), file: await photosFile() }
      if (await shareFile(r.file, `kosmetolog-foto-${today()}.json`)) { localStorage.lastPhotoBackup = r.at; setPhotoMsg('Копия фото сохранена') }
      setReady(null)
    } catch (e) {
      // фото собирались долго, и iPhone уже не считает это нажатием — просим нажать ещё раз
      if ((e as Error).name === 'NotAllowedError' && r && !ready) setReady(r)
      else { setReady(null); setPhotoMsg('Не получилось: ' + (e as Error).message) }
    }
    setBusy(false)
  }

  async function save() {
    setMsg('')
    try { if (await shareBackup()) { localStorage.lastBackup = today(); setLast(today()); setMsg('Копия сохранена') } }
    catch (e) { setMsg('Не получилось: ' + (e as Error).message) }
  }
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setMsg('')
    try {
      if (await isPhotosFile(f)) { setMsg('Загружаем фото…'); return setMsg(await restorePhotos(f)) }
      const b = parseBackup(await f.text())
      const owner = photoOwner(d.clients, b.clients)
      setLostPhotos(await db.photos.filter(p => owner(p.clientId) === undefined).count())
      setPreview(b)
    } catch (err) { setMsg((err as Error).message) }
  }
  async function restore() {
    const b = preview!
    // одна транзакция: если что-то пойдёт не так, старые данные останутся нетронутыми
    await db.transaction('rw', [db.clients, db.services, db.visits, db.certs, db.recs, db.photos], async () => {
      // фото остаются у своих клиентов; если клиента в копии нет, его фото удаляются вместе с ним
      const owner = photoOwner(await db.clients.toArray(), b.clients)
      const ids = await db.photos.toCollection().primaryKeys()
      for (const id of ids) {
        const p = (await db.photos.get(id))!
        const to = owner(p.clientId)
        if (to === undefined) await db.photos.delete(id)
        else if (to !== p.clientId) await db.photos.update(id, { clientId: to })
      }
      await Promise.all([db.clients.clear(), db.services.clear(), db.visits.clear(), db.certs.clear()])
      await db.clients.bulkAdd(b.clients); await db.services.bulkAdd(b.services)
      await db.visits.bulkAdd(b.visits); await db.certs.bulkAdd(b.certs)
      if (Array.isArray(b.recs)) { await db.recs.clear(); await db.recs.bulkAdd(b.recs) } // в старых копиях картинок нет — оставляем текущие
    })
    localStorage.removeItem('visitDrafts') // черновики приёмов относились к прежним карточкам
    if (b.server?.url && b.server.key) setServer(b.server)
    setPreview(null)
    setMsg('Данные восстановлены из копии')
  }
  const counts = (x: { clients: unknown[]; visits: unknown[]; certs: unknown[]; services: unknown[] }) =>
    `клиентов: ${x.clients.length}, записей: ${x.visits.length}, сертификатов: ${x.certs.length}, услуг: ${x.services.length}`

  return (
    <section>
      <h2>Резервные копии</h2>
      <div className="card pad-all">
        <p className="muted">Последняя копия: {last ? fmtDate(last) : 'ещё не сохраняли'}. Сохраняйте раз в неделю — в «Файлы», Telegram или на почту.</p>
        <button className="btn" onClick={save}>Сохранить копию</button>
        {photos > 0 && <>
          <p className="muted top-gap">Фото до и после ({photos}) сохраняются отдельным файлом. Последняя копия фото: {lastPhotos ? fmtDate(iso(new Date(lastPhotos))) : 'ещё не сохраняли'}.</p>
          <button className="btn" disabled={busy} onClick={savePhotos}>{busy ? 'Готовим фото…' : ready ? 'Готово, нажмите, чтобы сохранить' : 'Сохранить копию фото'}</button>
          {photoMsg && <p className="msg">{photoMsg}</p>}
        </>}
        <label className="btn ghost">Восстановить из копии<input type="file" accept=".json,application/json,text/plain" hidden onChange={pick} /></label>
        {msg && <p className="msg">{msg}</p>}
        {preview && (
          <div className="warn">
            <b>Копия от {fmtDate(preview.exportedAt.slice(0, 10))}</b><br />
            В ней {counts(preview)}.<br /><br />
            Сейчас в приложении {counts(d)} — <b>эти данные будут заменены</b>.
            {lostPhotos > 0 && <><br /><br /><b>Удалятся фото ({lostPhotos}) клиентов, которых в этой копии нет.</b> Если они нужны, сначала сохраните копию фото.</>}
            <button className="btn" onClick={restore}>Заменить данные копией</button>
            <button className="link" onClick={() => setPreview(null)}>Отмена</button>
          </div>
        )}
      </div>
    </section>
  )
}

function PinSection() {
  const [has, setHas] = useState(!!localStorage.pin)
  const [p, setP] = useState('')
  const [p2, setP2] = useState('')
  const [msg, setMsg] = useState('')
  const only = (s: string) => s.replace(/\D/g, '').slice(0, 4)
  function save() {
    if (p.length !== 4) return setMsg('PIN — это 4 цифры')
    if (p !== p2) return setMsg('PIN-коды не совпадают')
    localStorage.pin = p; setHas(true); setP(''); setP2(''); setMsg('PIN установлен')
  }
  return (
    <section>
      <h2>PIN-код</h2>
      <div className="card pad-all">
        <p className="muted">{has ? 'PIN включён: приложение спросит его при запуске и через 5 минут в фоне.' : 'PIN закрывает приложение от посторонних глаз, если телефон окажется в чужих руках.'}</p>
        <div className="row2 gap">
          <input className="box" type="password" inputMode="numeric" placeholder={has ? 'Новый PIN' : 'PIN'} value={p} onChange={e => setP(only(e.target.value))} />
          <input className="box" type="password" inputMode="numeric" placeholder="Ещё раз" value={p2} onChange={e => setP2(only(e.target.value))} />
        </div>
        <button className="btn" onClick={save}>{has ? 'Сменить PIN' : 'Включить PIN'}</button>
        {has && <button className="link" onClick={() => { localStorage.removeItem('pin'); setHas(false); setMsg('PIN выключен') }}>Выключить PIN</button>}
        {msg && <p className="msg">{msg}</p>}
      </div>
    </section>
  )
}

function Help() {
  return (
    <section>
      <h2>Инструкция</h2>
      <div className="card pad-all help">
        <p><b>Где хранятся данные.</b> Только в этом телефоне, внутри приложения. В интернет ничего не отправляется. Исключение — согласия, если подключён сервер: на нём хранятся ФИО, процедура, дата и текст согласия.</p>
        <p className="alert"><b>Важно:</b> если удалить иконку приложения с экрана «Домой», удалятся все данные. Перед удалением, сменой телефона или сбросом — сохраните копию.</p>
        <p><b>Резервная копия.</b> «Сохранить копию» → выберите «Сохранить в Файлы», Telegram или почту. Делайте раз в неделю.</p>
        <p><b>Фото до и после.</b> Хранятся в карточке клиента и никуда не отправляются. В галерею телефона снимки из приложения не попадают, поэтому сохраняйте и вторую копию: «Сохранить копию фото».</p>
        <p><b>Новый телефон.</b> На старом сохраните копию. На новом откройте ссылку в Safari → «Поделиться» → «На экран Домой», запустите с иконки → Ещё → «Восстановить из копии». Если есть копия фото, потом так же выберите и её.</p>
        <p><b>Обновления.</b> Когда выйдет новая версия, сверху появится «Доступна новая версия — Обновить». Данные при обновлении не трогаются.</p>
        {SHOW_CERTS && <p><b>Сертификаты.</b> Один сертификат — один визит. Запись «Пришла» гасит сертификат, «Отменена» или «Не пришла» — освобождает его снова.</p>}
        <p><b>Забыли PIN?</b> Сбросить его нельзя. Придётся удалить приложение (данные удалятся), установить заново и восстановить из копии.</p>
      </div>
    </section>
  )
}
