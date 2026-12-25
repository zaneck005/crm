import { createContext, useContext, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { fmtPhone, normPhone } from './logic'

/** Открыть полноэкранное окно (форму) поверх вкладок; null — закрыть */
export const SheetCtx = createContext<(n: ReactNode | null) => void>(() => {})
export const useSheet = () => useContext(SheetCtx)

// ponytail: вся база в памяти — хватит на тысячи клиентов; если станет медленно — запросы по индексам
export function useData() {
  const clients = useLiveQuery(() => db.clients.toArray(), []) ?? []
  const visits = useLiveQuery(() => db.visits.toArray(), []) ?? []
  const certs = useLiveQuery(() => db.certs.toArray(), []) ?? []
  const services = useLiveQuery(() => db.services.toArray(), []) ?? []
  services.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  clients.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  return { clients, visits, certs, services, cmap: new Map(clients.map(c => [c.id, c])) }
}
export type Data = ReturnType<typeof useData>

export const STATUS = { booked: 'Записана', came: 'Пришла', cancelled: 'Отменена', noshow: 'Не пришла' } as const
export const PAY = { cash: 'Наличные', card: 'Карта', transfer: 'Перевод', cert: 'Сертификат' } as const
export const CERT = { active: 'Действует', booked: 'Есть запись', used: 'Использован', expired: 'Истёк' } as const
export const money = (n: number) => (n || 0).toLocaleString('ru-RU') + ' ₽'

export function SheetFrame({ title, onSave, back = 'Отмена', children }: { title: string; onSave?: () => void; back?: string; children: ReactNode }) {
  const close = useSheet()
  return (
    <div className="sheet">
      <div className="sheet-head">
        <button className="link" onClick={() => close(null)}>{back}</button>
        <b>{title}</b>
        {onSave ? <button className="link strong" onClick={onSave}>Готово</button> : <span className="spacer" />}
      </div>
      <div className="sheet-body">{children}</div>
    </div>
  )
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="field"><span>{label}</span>{children}</label>
)

export const PhoneInput = ({ value, onChange }: { value: string; onChange: (digits: string) => void }) => (
  <input type="tel" inputMode="tel" placeholder="+7 (___) ___-__-__" value={fmtPhone(value)} onChange={e => onChange(normPhone(e.target.value))} />
)

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([k, l]) => <button key={k} className={k === value ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  )
}

export const Search = ({ value, onChange, placeholder }: { value: string; onChange: (s: string) => void; placeholder: string }) => (
  <input className="search" type="search" placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} />
)

const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
export const Icons = {
  visits: svg(<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></>),
  clients: svg(<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>),
  certs: svg(<><rect x="3" y="8" width="18" height="13" rx="2" /><path d="M3 12h18M12 8v13M12 8C10 4 6 4 6 6.5S12 8 12 8zm0 0c2-4 6-4 6-1.5S12 8 12 8z" /></>),
  recall: svg(<><path d="M6 10a6 6 0 0112 0c0 5 2 6 2 7H4c0-1 2-2 2-7z" /><path d="M10 20.5a2.2 2.2 0 004 0" /></>),
  more: svg(<><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>),
  phone: svg(<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z" />),
  chat: svg(<path d="M4 20l1.3-3.9A8 8 0 1112 20a8 8 0 01-4.1-1.1L4 20z" />),
  plane: svg(<path d="M21 4L3 11l6 2.5M21 4l-3 16-9-6.5M21 4L9 13.5V19l3-3" />),
  max: svg(<><rect x="3" y="3" width="18" height="18" rx="6" /><path d="M8 16V8l4 5 4-5v8" /></>),
  plus: svg(<path d="M12 5v14M5 12h14" />),
  camera: svg(<><path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" /><circle cx="12" cy="13.5" r="3.5" /></>),
  cross: svg(<path d="M7 7l10 10M17 7L7 17" />),
  share: svg(<><path d="M12 3v12M8 7l4-4 4 4" /><path d="M6 11H5v10h14V11h-1" /></>),
}

export const AddBtn = ({ onClick }: { onClick: () => void }) => (
  <button className="add" onClick={onClick} aria-label="Добавить">+</button>
)

/** Скопировать картинку и открыть чат по номеру. Копирование — первым делом: iOS разрешает его только сразу по нажатию */
export async function copyToChat(url: string, png: Blob) {
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]) } catch { return false }
  window.open(url, '_blank', 'noopener') // если iOS не откроет чат сам, ниже останется кнопка
  return true
}
export const SentNote = ({ sent }: { sent: { app: string; url: string; copied: boolean } }) => sent.copied ? (
  <div className="warn">
    <b>Картинка скопирована.</b> В чате {sent.app} нажмите на поле сообщения, выберите «Вставить» и отправьте.
    <a className="btn" href={sent.url} target="_blank" rel="noreferrer">Открыть чат {sent.app}</a>
  </div>
) : <div className="alert">Не получилось скопировать картинку. Нажмите кнопку ещё раз или отправьте картинку через «Поделиться».</div>

/** Отправить картинку через меню «Поделиться» (WhatsApp, Telegram, MAX…); false — меню закрыли, не отправив. Синхронно до share — иначе iOS не разрешит */
export async function shareImage(title: string, dataUrl: string): Promise<boolean> {
  const bin = atob(dataUrl.split(',')[1])
  const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0))
  const file = new File([bytes], (title || 'рекомендация') + '.jpg', { type: 'image/jpeg' })
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).then(() => true, () => false)
  const a = document.createElement('a') // компьютер: просто скачать
  a.href = dataUrl; a.download = file.name; a.click()
  return true
}
