import { useState, type ChangeEvent, type ReactNode } from 'react'
import { db, procLabel, procsOf, type Cert, type Client, type Visit } from './db'
import {
  addDays, APP, certInfo, clientHistory, certProblem, fmtDate, fmtDay, fmtPhone, fmtShort, matchClient,
  monthRevenue, nextCertNumber, normCert, parseBackup, today, type Backup, type CertState,
} from './logic'
import { CertForm, ClientForm, ServiceForm, VisitForm } from './forms'
import { AddBtn, CERT, money, Search, Seg, SheetFrame, STATUS, useData, useSheet, type Data } from './ui'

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

// ================= Сегодня =================
export function Today() {
  const d = useData()
  const t = today()
  const todays = d.visits.filter(v => v.date === t && v.status !== 'cancelled').sort(byTime)
  const week = d.visits.filter(v => v.date > t && v.date <= addDays(t, 7) && v.status === 'booked').sort(byTime)
  const expiring = d.certs.filter(c => c.expires && c.expires <= addDays(t, 30) && certInfo(c, d.visits, t).state === 'active')
    .sort((a, b) => a.expires.localeCompare(b.expires))
  const month = new Date().toLocaleDateString('ru-RU', { month: 'long' })
  const last = localStorage.lastBackup as string | undefined
  const needBackup = d.clients.length > 0 && (!last || addDays(last, 7) < t)

  return (
    <Page title="Сегодня" sub={fmtDay(t)}>
      {needBackup && <div className="warn">Резервную копию {last ? `не сохраняли с ${fmtDate(last)}` : 'ещё не сохраняли'}. Ещё → Сохранить копию.</div>}
      <CertCheck d={d} />
      <Card title="Записи на сегодня" empty="Сегодня записей нет">
        {todays.map(v => <VisitRow key={v.id} v={v} d={d} onCame={() => db.visits.update(v.id, { status: 'came' })} />)}
      </Card>
      <Card title="Ближайшие 7 дней" empty="Записей нет">
        {week.map(v => <VisitRow key={v.id} v={v} d={d} dateLabel={fmtShort(v.date)} />)}
      </Card>
      {expiring.length > 0 && <Card title="Сертификаты: срок кончается в течение 30 дней">{expiring.map(c => <CertRow key={c.id} c={c} d={d} />)}</Card>}
      <Card title={`Выручка за ${month}`}>
        <div className="stat">{money(monthRevenue(d.visits, t.slice(0, 7)))}<small>без визитов по сертификатам</small></div>
      </Card>
    </Page>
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

// ================= Записи =================
type VF = 'up' | 'month' | 'past' | 'all'
export function Visits() {
  const d = useData()
  const sheet = useSheet()
  const [f, setF] = useState<VF>('up')
  const [q, setQ] = useState('')
  const t = today()
  const s = q.trim().toLowerCase()
  const list = d.visits
    .filter(v => f === 'up' ? v.date >= t : f === 'month' ? v.date.startsWith(t.slice(0, 7)) : f === 'past' ? v.date < t : true)
    .filter(v => !s || [d.cmap.get(v.clientId)?.name, v.service, ...v.preps].some(x => x?.toLowerCase().includes(s)))
    .sort(byTime)
  const groups = new Map<string, Visit[]>() // не Map.groupBy: его нет в iOS до 17.4
  list.forEach(v => groups.set(v.date, [...(groups.get(v.date) ?? []), v]))
  const days = [...groups]
  if (f === 'past' || f === 'all') days.reverse()

  return (
    <Page title="Записи" action={<AddBtn onClick={() => sheet(<VisitForm />)} />}>
      <Seg value={f} onChange={setF} options={[['up', 'Предстоящие'], ['month', 'Месяц'], ['past', 'Прошедшие'], ['all', 'Все']]} />
      <Search value={q} onChange={setQ} placeholder="Клиент, услуга или препарат" />
      {!days.length && <div className="empty">Записей нет</div>}
      {days.map(([day, vs]) => (
        <Card key={day} title={fmtDay(day) + (day.slice(0, 4) !== t.slice(0, 4) ? ' ' + day.slice(0, 4) : '')}>
          {vs.map(v => <VisitRow key={v.id} v={v} d={d} />)}
        </Card>
      ))}
    </Page>
  )
}

// ================= Клиенты =================
export function Clients() {
  const d = useData()
  const sheet = useSheet()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<number>()
  const c = open ? d.cmap.get(open) : undefined
  if (c) return <ClientCard c={c} d={d} onBack={() => setOpen(undefined)} />

  const list = q.trim() ? d.clients.filter(x => matchClient(x, q)) : d.clients
  return (
    <Page title="Клиенты" action={<AddBtn onClick={() => sheet(<ClientForm />)} />}>
      <Search value={q} onChange={setQ} placeholder="Имя или телефон" />
      <Card empty={d.clients.length ? 'Никого не нашлось' : 'Клиентов пока нет — нажмите +'}>
        {list.map(x => (
          <div className="item" key={x.id} role="button" tabIndex={0} onClick={() => setOpen(x.id)}>
            <div className="grow"><b>{x.name}</b><small>{[fmtPhone(x.phone), ...new Set(procsOf(x).map(p => p.name))].filter(Boolean).join(' · ')}</small></div>
            {x.contra && <span className="badge red">!</span>}
            <span className="chev">›</span>
          </div>
        ))}
      </Card>
    </Page>
  )
}

function ClientCard({ c, d, onBack }: { c: Client; d: Data; onBack: () => void }) {
  const sheet = useSheet()
  const history = d.visits.filter(v => v.clientId === c.id).sort(byTime).reverse()
  const used = new Set(history.map(v => v.certNumber).filter(Boolean))
  const certs = d.certs.filter(x => (c.phone && x.phone === c.phone) || used.has(x.number))
  const kv = (k: string, v: string) => v && <div className="kv"><span>{k}</span><span>{v}</span></div>

  return (
    <>
      <button className="link" onClick={onBack}>‹ Клиенты</button>
      <Page title={c.name} action={<button className="link" onClick={() => sheet(<ClientForm client={c} />)}>Изменить</button>}>
        {c.contra && <div className="alert pre"><b>Противопоказания и аллергии</b><br />{c.contra}</div>}
        <div className="actions">
          <a className={c.phone ? '' : 'off'} href={c.phone ? 'tel:+' + c.phone : undefined}>Позвонить</a>
          <a className={c.phone ? '' : 'off'} href={c.phone ? 'https://wa.me/' + c.phone : undefined} target="_blank" rel="noreferrer">WhatsApp</a>
          <button onClick={() => sheet(<VisitForm preset={{ clientId: c.id }} />)}>Новая запись</button>
        </div>
        <button className="btn ghost" style={{ margin: "0 0 14px" }} onClick={() => sheet(<HistorySheet c={c} visits={history} />)}>История приёмов</button>
        <div className="card">
          {kv('Телефон', fmtPhone(c.phone))}
          {kv('Дата приёма', fmtDate(c.visitDate ?? ''))}
          {kv('Процедуры', procsOf(c).map(procLabel).join(', '))}
          {!c.phone && !c.visitDate && !c.procedures?.length && <div className="empty">Нажмите «Изменить», чтобы заполнить карточку</div>}
        </div>
        <Card title="История визитов" empty="Визитов пока нет">
          {history.map(v => <VisitRow key={v.id} v={v} d={d} dateLabel={fmtDate(v.date)} />)}
        </Card>
        {certs.length > 0 && <Card title="Сертификаты">{certs.map(x => <CertRow key={x.id} c={x} d={d} />)}</Card>}
      </Page>
    </>
  )
}

function HistorySheet({ c, visits }: { c: Client; visits: Visit[] }) {
  const h = clientHistory(procsOf(c), visits)
  return (
    <SheetFrame title={'История: ' + c.name}>
      {!h.length && <div className="empty">Приёмов пока нет</div>}
      {h.map(x => (
        <Card key={x.date} title={x.date ? fmtDate(x.date) : 'Без даты'}>
          {x.procs.map((p, i) => <div className="kv" key={'p' + i}><span>{p.name}</span><span>{p.prep || '—'}</span></div>)}
          {x.visits.map(v => <div className="kv" key={v.id}><span>{v.service || 'Запись'} · {STATUS[v.status]}</span><span>{v.preps.join(', ') || '—'}</span></div>)}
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
      <BackupSection d={d} />
      <PinSection />
      <Help />
    </Page>
  )
}

async function shareBackup(): Promise<boolean> {
  const data = {
    app: APP, version: 1, exportedAt: new Date().toISOString(),
    clients: await db.clients.toArray(), services: await db.services.toArray(), visits: await db.visits.toArray(), certs: await db.certs.toArray(),
  }
  const name = `kosmetolog-kopiya-${today()}.json`
  const body = JSON.stringify(data)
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
    try { setPreview(parseBackup(await f.text())) } catch (err) { setMsg((err as Error).message) }
  }
  async function restore() {
    const b = preview!
    // одна транзакция: если что-то пойдёт не так, старые данные останутся нетронутыми
    await db.transaction('rw', [db.clients, db.services, db.visits, db.certs], async () => {
      await Promise.all([db.clients.clear(), db.services.clear(), db.visits.clear(), db.certs.clear()])
      await db.clients.bulkAdd(b.clients); await db.services.bulkAdd(b.services)
      await db.visits.bulkAdd(b.visits); await db.certs.bulkAdd(b.certs)
    })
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
        <label className="btn ghost">Восстановить из копии<input type="file" accept=".json,application/json,text/plain" hidden onChange={pick} /></label>
        {msg && <p className="msg">{msg}</p>}
        {preview && (
          <div className="warn">
            <b>Копия от {fmtDate(preview.exportedAt.slice(0, 10))}</b><br />
            В ней {counts(preview)}.<br /><br />
            Сейчас в приложении {counts(d)} — <b>эти данные будут заменены</b>.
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
        <p><b>Где хранятся данные.</b> Только в этом телефоне, внутри приложения. В интернет ничего не отправляется.</p>
        <p className="alert"><b>Важно:</b> если удалить иконку приложения с экрана «Домой», удалятся все данные. Перед удалением, сменой телефона или сбросом — сохраните копию.</p>
        <p><b>Резервная копия.</b> «Сохранить копию» → выберите «Сохранить в Файлы», Telegram или почту. Делайте раз в неделю.</p>
        <p><b>Новый телефон.</b> На старом сохраните копию. На новом откройте ссылку в Safari → «Поделиться» → «На экран Домой», запустите с иконки → Ещё → «Восстановить из копии».</p>
        <p><b>Обновления.</b> Когда выйдет новая версия, сверху появится «Доступна новая версия — Обновить». Данные при обновлении не трогаются.</p>
        <p><b>Сертификаты.</b> Один сертификат — один визит. Запись «Пришла» гасит сертификат, «Отменена» или «Не пришла» — освобождает его снова.</p>
        <p><b>Забыли PIN?</b> Сбросить его нельзя. Придётся удалить приложение (данные удалятся), установить заново и восстановить из копии.</p>
      </div>
    </section>
  )
}
