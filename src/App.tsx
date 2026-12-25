import { useEffect, useState, type ReactNode } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Calendar, Certs, Clients, More, SHOW_CERTS } from './screens'
import { DueCount, Recall } from './recall'
import { db } from './db'
import { today } from './logic'
import { fetchSigned, getServer } from './server'
import { Icons, SheetCtx } from './ui'

const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
const installed = (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches

const RECALL = 'Пора позвать'
const TABS: [string, () => ReactNode, ReactNode][] = [
  ['Выручка', Calendar, Icons.visits],
  ['Клиенты', Clients, Icons.clients],
  [RECALL, Recall, Icons.recall],
  ...(SHOW_CERTS ? [['Сертификаты', Certs, Icons.certs] as [string, () => ReactNode, ReactNode]] : []),
  ['Ещё', More, Icons.more],
]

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

// В Safari (не с экрана «Домой») данные хранятся отдельно и могут пропасть — туда не пускаем
export default function App() {
  return ios && !installed ? <Install /> : <Main />
}

function Main() {
  const [tab, setTab] = useState(0)
  const [sheet, setSheet] = useState<ReactNode>(null)
  const [, setDay] = useState(today) // приложение неделями не закрывают: на новый день экран и число на вкладке обновляются
  const [locked, setLocked] = useState(() => !!localStorage.pin)
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW: (_, r) => { if (r) setInterval(() => r.update(), 60 * 60 * 1000) },
  })

  useEffect(() => { navigator.storage?.persist?.() }, [])
  useEffect(() => { // нет связи — попробуем в следующий раз
    const f = () => { if (!document.hidden) { setDay(today()); syncConsents().catch(() => {}) } }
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

  if (locked) return <Lock onOk={() => setLocked(false)} />
  const Screen = TABS[tab][1]
  return (
    <SheetCtx.Provider value={setSheet}>
      {needRefresh && (
        <div className="update">Доступна новая версия<button onClick={() => updateServiceWorker(true)}>Обновить</button></div>
      )}
      <main><Screen /></main>
      <nav className="tabs">
        {TABS.map(([label, , icon], i) => (
          <button key={label} className={i === tab ? 'on' : ''} onClick={() => { setTab(i); scrollTo(0, 0) }}>{icon}{label === RECALL && <DueCount />}<span>{label}</span></button>
        ))}
      </nav>
      {sheet && <div className="overlay">{sheet}</div>}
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
