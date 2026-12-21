import Dexie, { type EntityTable } from 'dexie'

export type Status = 'booked' | 'came' | 'cancelled' | 'noshow'
export type Payment = 'cash' | 'card' | 'transfer' | 'cert'

/** phone хранится цифрами: 79991234567 */
/** procedures может отсутствовать у клиентов, заведённых до его появления — читать как c.procedures ?? [] */
export interface Client { id: number; name: string; phone: string; birthday: string; procedures?: string[]; contra: string }
export const PROCEDURES = ['Ботокс', 'Губы', 'Био', 'Липолитик']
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
}

// При изменении структуры — добавить db.version(2)..., старые данные Dexie перенесёт сам
db.version(1).stores({
  clients: '++id',
  services: '++id',
  visits: '++id, clientId, date, certNumber',
  certs: '++id, &number',
})
