import { useEffect, useState, type ReactNode } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Calendar, Certs, Clients, More, SHOW_CERTS } from './screens'
import { db } from './db'
import { anketaSaved, fetchAnketas, fetchSigned, getServer } from './server'
import { today } from './logic'
import { Icons, NavCtx, SheetCtx } from './ui'

const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
const installed = (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches

const TABS: [string, () => ReactNode, ReactNode][] = [
  ['Выручка', Calendar, Icons.visits],
  ['Клиенты', Clients, Icons.clients],
  ...(SHOW_CERTS ? [['Сертификаты', Certs, Icons.certs] as [string, () => ReactNode, ReactNode]] : []),
  ['Ещё', More, Icons.more],
]

const CLIENTS = 1 // с этой вкладки приложение открывается

/** Забрать с сервера ответы на отправленные согласия и сохранить их в карточках */
async function syncConsents() {
  const server = getServer()
  if (!server) return
  const waiting = (await db.clients.toArray()).flatMap(c => c.consents ?? []).filter(x => x.auto && !x.text).map(x => x.code)
  if (!waiting.length) return
  const signed = await fetchSigned(server, waiting)
  if (!Object.keys(signed).length) return
  await db.clients.toCollection().modify(c => {
    for (const x of c.consents ?? []) if (x.auto && !x.text && signed[x.code]) Object.assign(x, { got: signed[x.code].date, text: signed[x.code].text })
  })
}

/** Забрать заполненные анкеты. С сервера ответ стираем только после того, как он записан в телефон */
async function syncAnketas() {
  const server = getServer()
  if (!server) return
  const waiting = (await db.clients.toArray()).flatMap(c => c.anketas ?? []).filter(x => !x.text).map(x => x.code)
  if (!waiting.length) return
  const answers = await fetchAnketas(server, waiting)
  if (!Object.keys(answers).length) return
  const saved: string[] = []
  await db.clients.toCollection().modify(c => {
    for (const x of c.anketas ?? []) {
      const a = answers[x.code]
      if (x.text || !a) continue
      Object.assign(x, { got: a.date, text: a.text, risks: a.risks, yes: a.yes })
      saved.push(x.code)
    }
  })
  if (saved.length) await anketaSaved(server, saved)
}

// В Safari (не с экрана «Домой») данные хранятся отдельно и могут пропасть — туда не пускаем
export default function App() {
  return ios && !installed ? <Install /> : <Main />
}

function Main() {
  const [tab, setTab] = useState(CLIENTS)
  const [client, setClient] = useState<number>()
  const [fromCalendar, setFrom] = useState(false)
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [sheet, setSheet] = useState<ReactNode>(null)
  const [locked, setLocked] = useState(() => !!localStorage.pin)
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW: (_, r) => { if (r) setInterval(() => r.update(), 60 * 60 * 1000) },
  })

  useEffect(() => { navigator.storage?.persist?.() }, [])
  useEffect(() => { // нет связи — попробуем в следующий раз
    const f = () => { if (!document.hidden) { syncConsents().catch(() => {}); syncAnketas().catch(() => {}) } }
    f()
    const t = setInterval(f, 15000)
    document.addEventListener('visibilitychange', f)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f) }
  }, [])
  useEffect(() => { // PIN снова спрашивается, если приложение было в фоне дольше 5 минут
    let hiddenAt = 0
    const f = () => {
      if (document.hidden) hiddenAt = Date.now()
      else if (localStorage.pin && Date.now() - hiddenAt > 5 * 60 * 1000) setLocked(true)
    }
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [])

  const Screen = TABS[tab][1]
  const nav = {
    client, month, fromCalendar, setMonth,
    openClient: (id: number, cal = false) => { setSheet(null); setFrom(cal); setClient(id); setTab(CLIENTS) },
    back: () => { setClient(undefined); if (fromCalendar) setTab(0) },
  }
  const goTab = (i: number) => { setTab(i); setClient(undefined); setMonth(today().slice(0, 7)); scrollTo(0, 0) }
  return (
    <SheetCtx.Provider value={setSheet}>
    <NavCtx.Provider value={nav}>
      {locked && <Lock onOk={() => setLocked(false)} />}
      {/* под PIN экран прячется, а не закрывается: начатое в форме остаётся на месте */}
      <div hidden={locked}>
      {needRefresh && (
        <div className="update">Доступна новая версия<button onClick={() => updateServiceWorker(true)}>Обновить</button></div>
      )}
      <main><Screen /></main>
      <nav className="tabs">
        {TABS.map(([label, , icon], i) => (
          <button key={label} className={i === tab ? 'on' : ''} onClick={() => goTab(i)}>{icon}<span>{label}</span></button>
        ))}
      </nav>
      {sheet && <div className="overlay">{sheet}</div>}
      </div>
    </NavCtx.Provider>
    </SheetCtx.Provider>
  )
}

function Lock({ onOk }: { onOk: () => void }) {
  const [p, setP] = useState('')
  const [bad, setBad] = useState(false)
  return (
    <div className="center">
      <img src={import.meta.env.BASE_URL + 'logo.png'} alt="" className="logo" />
      <h1>Введите PIN</h1>
      <input className="pin" type="password" inputMode="numeric" autoFocus value={p} onChange={e => {
        const v = e.target.value.replace(/\D/g, '').slice(0, 4)
        setP(v); setBad(false)
        if (v.length === 4) { if (v === localStorage.pin) onOk(); else { setBad(true); setP('') } }
      }} />
      {bad && <p className="alert">Неверный PIN</p>}
    </div>
  )
}

function Install() {
  return (
    <div className="center">
      <img src={import.meta.env.BASE_URL + 'logo.png'} alt="" className="logo" />
      <h1>TE LOVE TI</h1>
      <p><b>Сначала установите приложение:</b></p>
      <ol>
        <li>Нажмите «Поделиться» <span className="inline-icon">{Icons.share}</span> внизу экрана Safari</li>
        <li>Выберите «На экран Домой» (если не видно — прокрутите список вниз)</li>
        <li>Нажмите «Добавить» и откройте приложение с новой иконки</li>
      </ol>
      <p className="alert">Здесь, в Safari, вносить данные нельзя: они хранятся отдельно от установленного приложения и могут пропасть.</p>
      <p className="muted">Все данные хранятся только в телефоне. Если удалить иконку приложения, удалятся и все данные — поэтому регулярно сохраняйте резервную копию (Ещё → Сохранить копию).</p>
    </div>
  )
}
