import Dexie, { type EntityTable } from 'dexie'
import { moveRecall } from './logic.ts'

export type Status = 'booked' | 'came' | 'cancelled' | 'noshow'
export type Payment = 'cash' | 'card' | 'transfer' | 'cert'

/** phone хранится цифрами: 79991234567 */
/** max: ссылка на профиль в MAX (max.ru/u/...) — по номеру MAX чат не открывает */
/** payments: дата приёма (ГГГГ-ММ-ДД) → сумма за день, ₽ */
/** procedures: в ранней версии — просто названия строками; читать только через procsOf() */
export interface Client { id: number; name: string; phone: string; visitDate?: string; max?: string; payments?: Record<string, number>; procedures?: (Proc | string)[]; contra: string; consents?: Consent[]; recall?: Recall }
/** Из первой версии «Пора позвать»; при обновлении переносится в процедуры (moveRecall) */
export interface Recall { wrote?: string; put?: string; until?: string }
/** Согласие на процедуру. sent, got — даты отправки ссылки и получения ответа (ГГГГ-ММ-ДД); code связывает ответ с клиентом;
 *  text — полученное согласие целиком, после сохранения не меняется; auto — ответ приходит сам через сервер, code — его адрес */
export interface Consent { code: string; proc: string; sent: string; got?: string; text?: string; auto?: boolean }
/** date — дата приёма (ГГГГ-ММ-ДД); у старых записей может не быть.
 *  remind — через сколько ждём клиента снова или точная дата (ГГГГ-ММ-ДД): '' — не напоминать, нет значения — ещё не выбрали.
 *  reminded — когда отправили открытку-напоминание; later — «Отложить»: до этой даты в списке не показывать */
export interface Proc { name: string; prep: string; date?: string; remind?: Remind; reminded?: string; later?: string }
export type RemindTerm = '7d' | '14d' | '1m' | '3m' | '6m'
export type Remind = RemindTerm | `${number}-${number}-${number}` | ''

/** Процедуры и препараты к каждой. Новые — только в конец и с тем же названием в списке PROCS в public/consent.html:
 *  в ссылке на согласие процедура передаётся номером по порядку */
export const PROCEDURES: Record<string, string[]> = {
  'Ботокс': ['Релатокс', 'Диспорт', 'Ботулакс', 'RF', 'Набота'],
  'Коррекция ботокс': ['Релатокс', 'Диспорт', 'Ботулакс', 'RF', 'Набота'],
  'Губы': ['Стилаж', 'Белотеро', 'Дермалекс'],
  'Коррекция губ': ['Стилаж', 'Белотеро', 'Дермалекс'],
  'Био': ['Дельфинья кожа', 'Реви Стронг', 'Мезо Вартон', 'Принетс'],
  'Липолитик': ['Стройность', 'Меза скульптор'],
}
export const ALL_PREPS = Object.values(PROCEDURES).flat()
export const procsOf = (c: { procedures?: (Proc | string)[] }): Proc[] =>
  (c.procedures ?? []).map(p => (typeof p === 'string' ? { name: p, prep: '' } : p))
export const procLabel = (p: Proc) => (p.prep ? `${p.name} (${p.prep})` : p.name)
/** Картинка, загруженная вручную. В приложении больше не показывается (рекомендации рисует rec.ts), но хранится и попадает в резервную копию */
export interface Rec { id: number; title: string; image: string }
/** Фото клиента (JPEG как data-URL). Пара «до/после» — это снимки с одинаковыми proc и start (дата процедуры);
 *  date — когда снято (ГГГГ-ММ-ДД), at — точное время добавления, по нему порядок и напоминание о копии */
export interface Photo { id: string; clientId: number; proc: string; start: string; kind: 'before' | 'after'; date: string; at: string; image: string; thumb: string }
export interface Service { id: number; name: string; price: number; duration: number }
export interface Visit {
  id: number; clientId: number; date: string; time: string; service: string; price: number
  preps: string[]; notes: string; status: Status; payment: Payment; certNumber: string
}
/** Статус сертификата не хранится, а вычисляется по записям (см. certInfo) — так он не может «разъехаться». */
export interface Cert {
  id: number; number: string; owner: string; phone: string; service: string; amount: number
  issued: string; expires: string; buyer: string; notes: string
}

export const db = new Dexie('crm') as Dexie & {
  clients: EntityTable<Client, 'id'>
  services: EntityTable<Service, 'id'>
  visits: EntityTable<Visit, 'id'>
  certs: EntityTable<Cert, 'id'>
  recs: EntityTable<Rec, 'id'>
  photos: EntityTable<Photo, 'id'>
}

// При изменении структуры — добавить db.version(2)..., старые данные Dexie перенесёт сам
db.version(1).stores({
  clients: '++id',
  services: '++id',
  visits: '++id, clientId, date, certNumber',
  certs: '++id, &number',
})
db.version(2).stores({ recs: '++id' })
db.version(3).stores({ photos: 'id, clientId, at' })
db.version(4).upgrade(t => t.table<Client>('clients').toCollection().modify((c, ref) => { ref.value = moveRecall(c) }))
