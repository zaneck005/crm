import type { Cert, Client, Photo, Proc, Rec, Remind, RemindTerm, Service, Visit } from './db'

// ---------- даты (строки ГГГГ-ММ-ДД, местное время) ----------
const pad = (n: number, w = 2) => String(n).padStart(w, '0')
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = () => iso(new Date())
const at = (s: string) => new Date(s + 'T12:00:00')
export const addDays = (s: string, n: number) => { const d = at(s); d.setDate(d.getDate() + n); return iso(d) }
export const addMonths = (s: string, n: number) => { const d = at(s); d.setMonth(d.getMonth() + n); return iso(d) }
export const fmtDate = (s: string) => (s ? s.split('-').reverse().join('.') : '')
export const fmtDay = (s: string) => at(s).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
export const fmtShort = (s: string) => at(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })

/** История приёмов клиента: по датам, новые сверху, «без даты» в конце */
export function clientHistory(procs: Proc[], visits: Visit[], payments: Record<string, number> = {}) {
  const m = new Map<string, { procs: Proc[]; visits: Visit[]; sum: number }>()
  const at = (d: string) => m.get(d) ?? m.set(d, { procs: [], visits: [], sum: 0 }).get(d)!
  for (const [d, sum] of Object.entries(payments)) at(d).sum = sum
  for (const p of procs) at(p.date ?? '').procs.push(p)
  for (const v of visits) if (v.status !== 'cancelled') at(v.date).visits.push(v)
  return [...m].sort(([a], [b]) => (!a ? 1 : !b ? -1 : b.localeCompare(a))).map(([date, x]) => ({ date, ...x }))
}

/** Убрать приём за день: его процедуры и сумму. date '' — процедуры без даты */
export function removeDay(procs: Proc[], payments: Record<string, number> = {}, date: string) {
  const { [date]: _, ...rest } = payments
  const left = procs.filter(p => (p.date ?? '') !== date)
  const visitDate = [...left.map(p => p.date ?? ''), ...Object.keys(rest)].filter(Boolean).sort().pop() ?? ''
  return { procedures: left, payments: rest, visitDate }
}

// ---------- кого пора позвать ----------
/** Сроки напоминания: название, дни, месяцы */
export const REMIND: Record<RemindTerm, [string, number, number]> = {
  '7d': ['Через неделю', 7, 0], '14d': ['Через 2 недели', 14, 0], '1m': ['Через месяц', 0, 1], '3m': ['Через 3 месяца', 0, 3], '6m': ['Через полгода', 0, 6],
}
const isTerm = (r: Remind): r is RemindTerm => r in REMIND
/** Когда ждём клиента: срок считается от приёма, точная дата — как есть */
export const remindDate = (from: string, r: Exclude<Remind, ''>): string => (isTerm(r) ? addMonths(addDays(from, REMIND[r][1]), REMIND[r][2]) : r)
/** С какого дня показывать в списке: заранее, чтобы успеть договориться. За неделю, а при сроке в неделю или две — за 3 дня */
export const showDate = (p: Proc & { date: string }) =>
  p.remind === '' ? '' : p.later || (p.remind ? addDays(remindDate(p.date, p.remind), p.remind === '7d' || p.remind === '14d' ? -3 : -7) : '')
/** Коррекция → её процедура: это один и тот же курс, последний приём из двух заменяет напоминание прошлого */
const BASE: Record<string, string> = { 'коррекция ботокс': 'ботокс', 'коррекция губ': 'губы' }
const baseOf = (name: string) => { const n = name.trim().toLowerCase(); return BASE[n] ?? n }
/** После ботокса и губ в первые два месяца зовём на коррекцию, позже — на повтор */
const CORRECTION_DAYS = 60

/** Последний приём по каждой процедуре (дата есть всегда) */
export function lastProcs(procs: Proc[]) {
  const m = new Map<string, Proc & { date: string }>()
  for (const p of procs) if (p.date && p.date >= (m.get(baseOf(p.name))?.date ?? '')) m.set(baseOf(p.name), { ...p, date: p.date })
  return [...m.values()]
}
/** Срок, который выбирали для этой процедуры в последний раз; точные даты и «не напоминать» не повторяем */
export function lastRemind(clients: Client[], name: string): Remind | undefined {
  let best: Proc | undefined
  for (const c of clients) for (const p of c.procedures ?? [])
    if (typeof p !== 'string' && p.name === name && p.remind && isTerm(p.remind) && (p.date ?? '') >= (best?.date ?? '')) best = p
  return best?.remind
}
/** Поменять напоминание у последнего приёма по процедуре */
export const patchLast = (procs: Proc[], last: Proc, patch: Partial<Pick<Proc, 'remind' | 'reminded' | 'later'>>): Proc[] =>
  procs.map(p => (p.date === last.date && baseOf(p.name) === baseOf(last.name) ? { ...p, ...patch } : p))

/** Открытка: «пора на коррекцию» или «давно не виделись» */
export type CardKind = 'correction' | 'long'
export const cardKind = (p: Proc & { date: string }, on: string): CardKind =>
  (['ботокс', 'губы'].includes(p.name.trim().toLowerCase()) && on <= addDays(p.date, CORRECTION_DAYS) ? 'correction' : 'long')

/** Сколько месяцев без визитов считаем «давно не были» и через сколько месяцев напоминание можно повторить */
export const LONG_MONTHS = 6
export const REPEAT_MONTHS = 1

/** asked — скоро или уже прошла дата, которую выбрал администратор; long — дату не выбирали, но давно не были; reminded — недавно напомнили, ждём ответа */
export type RecallGroup = 'asked' | 'long' | 'reminded'
/** due — когда ждём клиента, '' — дату не выбирали */
export type RecallItem = Proc & { date: string; due: string; show: string }
export interface RecallRow { c: Client; group: RecallGroup; items: RecallItem[]; due: string }
/** Весь список: клиент стоит в одной группе, дольше всех ждут — сверху; unset — кому дату ещё не выбрали */
export function recallList(clients: Client[], visits: Visit[], on: string) {
  const rows: RecallRow[] = [], unset: Client[] = []
  const byClient = new Map<number, Proc[]>()
  // приёмы по сертификатам хранятся отдельно от процедур в карточке
  for (const v of visits) if (v.status === 'came' || (v.status === 'booked' && v.date > on))
    byClient.set(v.clientId, [...(byClient.get(v.clientId) ?? []), { name: v.service, prep: '', date: v.date, remind: '' }])
  for (const c of clients) {
    const last = lastProcs([...(c.procedures ?? []).filter(p => typeof p !== 'string') as Proc[], ...(byClient.get(c.id) ?? [])])
    const items = last.map(p => ({ ...p, due: p.remind ? remindDate(p.date, p.remind) : '', show: showDate(p) }))
    const asked = items.filter(p => p.show && p.show <= on && p.date <= on)
    const came = last.map(p => p.date).sort().pop() ?? ''
    // давно не были: ни одного приёма за полгода и на будущее ничего не назначено
    const long = came && came <= addMonths(on, -LONG_MONTHS) && !items.some(p => p.due > on || p.show > on)
      ? items.filter(p => p.remind === undefined && !p.show).map(p => ({ ...p, show: addMonths(p.date, LONG_MONTHS) })) : []
    // после напоминания месяц не предлагаем снова, если не отложили на более ранний день
    const waiting = (p: RecallItem) => !!p.reminded && !(p.later && p.later > p.reminded) && addMonths(p.reminded, REPEAT_MONTHS) > on
    const add = (group: RecallGroup, xs: RecallItem[]) => {
      if (!xs.length) return false
      const key = (p: RecallItem) => p.due || p.show
      xs.sort((a, b) => key(a).localeCompare(key(b)))
      return rows.push({ c, group, items: xs, due: key(xs[0]) }) > 0
    }
    if (!add('asked', asked.filter(p => !waiting(p))) && !add('reminded', asked) && !add('long', long.filter(p => !waiting(p)))) add('reminded', long)
    if (c.procedures?.length && !long.length && (!last.length || last.some(p => p.remind === undefined))) unset.push(c)
  }
  rows.sort((a, b) => a.due.localeCompare(b.due) || a.c.name.localeCompare(b.c.name, 'ru'))
  return { rows, unset }
}

/** Прежний вид: «Написали» и «Отложить» хранились на клиента, теперь — у каждой процедуры */
export function moveRecall(c: Client): Client {
  const { recall: r, ...rest } = c
  if (!r) return c
  let procs = (c.procedures ?? []) as Proc[]
  for (const p of lastProcs(procs.filter(p => typeof p !== 'string'))) {
    if (!p.remind) continue
    const due = remindDate(p.date, p.remind)
    if (r.put && r.until !== undefined && (r.until === '' || (p.date < r.put && due < r.until))) procs = patchLast(procs, p, r.until ? { later: r.until } : { remind: '' })
    if (r.wrote && p.date < r.wrote && due <= r.wrote) procs = patchLast(procs, p, { reminded: r.wrote })
  }
  return { ...rest, procedures: procs }
}

const plural = (n: number, one: string, few: string, many: string) =>
  `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`
/** Как давно был приём: «визит 5 дней назад», с двух недель — в неделях, с двух месяцев — в месяцах */
export function agoText(date: string, on: string) {
  const days = Math.round((at(on).getTime() - at(date).getTime()) / 86400000)
  if (days < 1) return 'визит сегодня'
  const [y, m, d] = date.split('-').map(Number), [Y, M, D] = on.split('-').map(Number)
  const months = (Y - y) * 12 + M - m - (D < d ? 1 : 0)
  return `визит ${months >= 2 ? plural(months, 'месяц', 'месяца', 'месяцев') : days >= 14 ? plural(Math.floor(days / 7), 'неделю', 'недели', 'недель') : plural(days, 'день', 'дня', 'дней')} назад`
}
/** «ждём 26 декабря», а если день прошёл — «ждали 20 декабря» */
export const expectText = (due: string, on: string) =>
  (due < on ? 'ждали ' : 'ждём ') + at(due).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
/** Текст к открытке; отправляют его вместе с ней, администратор может поправить */
export function cardText(kind: CardKind, name: string) {
  const n = name.trim()
  return `${n ? n + ', здравствуйте' : 'Здравствуйте'}! ${kind === 'correction' ? 'Когда вам удобно прийти?' : 'Как вы? Надеюсь, результат вас по-прежнему радует. Чтобы он сохранялся подольше, советую не делать слишком больших перерывов. Если появятся вопросы, пишите, я всегда на связи 🤍'}`
}

// ---------- картинки-рекомендации ----------
export type RecKind = 'botox' | 'lips' | 'bio' | 'lipo'
export const REC_TITLE: Record<RecKind, string> = {
  botox: 'Рекомендации после ботокса', lips: 'Рекомендации для губ',
  bio: 'Рекомендации после биоревитализации', lipo: 'Рекомендации после липолитика',
}
/** Процедура → рекомендация; после коррекции отправляется та же, что после самой процедуры */
const REC_FOR: Record<string, RecKind> = {
  'ботокс': 'botox', 'коррекция ботокс': 'botox', 'губы': 'lips', 'коррекция губ': 'lips', 'био': 'bio', 'липолитик': 'lipo',
}
/** Какие рекомендации можно отправить: есть картинка для процедуры и указан любой препарат */
export function recKinds(procs: Proc[]): RecKind[] {
  const kinds = procs.filter(p => p.prep.trim()).map(p => REC_FOR[p.name.trim().toLowerCase()])
  return [...new Set(kinds.filter(Boolean))]
}
/** Ссылка на чат по номеру; null — номера нет или он неполный */
export function chatLink(app: 'wa' | 'tg', phone: string, text = '') {
  const p = normPhone(phone)
  if (p.length !== 11) return null
  return (app === 'wa' ? 'https://wa.me/' : 'https://t.me/+') + p + (text && '?text=' + encodeURIComponent(text))
}
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
/** Ссылка на страницу согласия. После # — одно число в 62-ричной записи: процедуры (биты), телефон без 7 (10 цифр),
 *  номер согласия (8 цифр). Эта часть остаётся в телефоне клиента и на сервер сайта не уходит */
export function consentLink(page: string, procs: number[], phone: string, code: string) {
  const mask = procs.reduce((m, i) => m | (1 << i), 0)
  let n = BigInt(mask + normPhone(phone).slice(1) + digits(code)), s = ''
  for (; n > 0n; n /= 62n) s = B62[Number(n % 62n)] + s
  return page + '#' + s
}
export const consentText = (link: string) =>
  'Здравствуйте! Перед процедурой, пожалуйста, прочитайте согласие, отметьте пункты и нажмите «Отправить согласие».\n\n' + link
/** Проверить сообщение клиента (его составляет public/consent.html) и найти, на какое отправленное согласие это ответ */
export function matchConsent(text: string, c: Client, all: Client[]): { index: number; text: string } | { error: string } {
  const get = (k: string) => text.match(new RegExp(k + ':[ \\t]*(.+)'))?.[1].trim() ?? ''
  const code = get('Номер согласия'), list = c.consents ?? []
  if (!code || !get('ФИО') || !get('Дата')) return { error: 'Это не похоже на согласие. Скопируйте сообщение клиента целиком и попробуйте ещё раз.' }
  const index = list.findIndex(x => x.code === code)
  if (index < 0) {
    const other = all.find(x => x.consents?.some(y => y.code === code))
    return { error: other ? `Это согласие другого клиента: ${other.name}` : 'Такого согласия клиенту не отправляли' }
  }
  if (list[index].text) return { error: 'Это согласие уже сохранено' }
  if (get('Процедура') !== list[index].proc) return { error: `В согласии другая процедура: ${get('Процедура') || 'не указана'}` }
  if ((text.match(/✅/g) ?? []).length !== 4) return { error: 'В согласии отмечены не все пункты' }
  return { index, text: text.trim() }
}
/** Имя для обращения: первое слово, а если это явная фамилия («Иванова Анна») — второе */
export function firstName(full: string) {
  const [a = '', b] = full.trim().split(/\s+/)
  return b && /.(ова|ева|ёва|ская|цкая)$/i.test(a) ? b : a
}
/** Обращение на картинке: жирная часть и обычный текст за ней */
export function greeting(kind: RecKind, name: string) {
  const n = name.trim()
  if (kind !== 'lips') return { bold: n ? `${n}, здравствуйте!` : 'Здравствуйте!', text: '' }
  const rest = 'ближайшие дни губы будут меняться, и\u00a0мысли о\u00a0них тоже. Это нормально: отёк спадёт, а\u00a0результат оценим через 10–14\u00a0дней.'
  return n ? { bold: n + ',', text: 'в\u00a0' + rest } : { bold: '', text: 'В\u00a0' + rest }
}
/** Разбивка на строки не шире maxW; первая строка начинается с отступа start */
export function flowWords(text: string, maxW: number, start: number, width: (s: string) => number) {
  const out = ['']
  for (const w of text.split(' ').filter(Boolean)) {
    const i = out.length - 1, line = out[i] ? out[i] + ' ' + w : w
    if ((i ? 0 : start) + width(line) <= maxW || (!out[i] && (i || !start))) out[i] = line
    else out.push(w)
  }
  return out
}

// ---------- фото до и после ----------
export interface PhotoSet { proc: string; start: string; before: Photo[]; after: Photo[] }
/** Фото клиента по процедурам: новые процедуры сверху, внутри — в порядке съёмки */
export function photoSets(photos: Photo[]): PhotoSet[] {
  const m = new Map<string, PhotoSet>()
  for (const p of [...photos].sort((a, b) => a.at.localeCompare(b.at))) {
    const key = p.start + p.proc
    if (!m.has(key)) m.set(key, { proc: p.proc, start: p.start, before: [], after: [] })
    m.get(key)![p.kind].push(p)
  }
  return [...m.values()].sort((a, b) => b.start.localeCompare(a.start) || a.proc.localeCompare(b.proc, 'ru'))
}
type Person = Pick<Client, 'id' | 'name' | 'phone'>
/** Тот же человек: в карточке могли поправить имя или телефон, но не то и другое сразу */
const samePerson = (a: Person, b: Person) => a.name === b.name || (!!a.phone && a.phone === b.phone)
/** Чьи фото: номер клиента в копии → номер здесь; undefined — такого клиента нет (чужому фото не отдаём) */
export function photoOwner(from: Person[], to: Person[]) {
  const src = new Map(from.map(c => [c.id, c])), dst = new Map(to.map(c => [c.id, c]))
  return (id: number): number | undefined => {
    const a = src.get(id), b = dst.get(id)
    if (!a) return undefined
    if (b && samePerson(a, b)) return id
    const same = to.filter(c => c.name === a.name && c.phone === a.phone)
    return same.length === 1 ? same[0].id : undefined
  }
}
export const PHOTOS_KIND = 'photos'
export function photoHeader(line: string): { count: number; clients: Person[] } {
  let o: any
  try { o = JSON.parse(line) } catch { throw new Error('Файл с фото повреждён') }
  if (o?.app !== APP || o.kind !== PHOTOS_KIND || !Array.isArray(o.clients)) throw new Error('Это не копия фото из этого приложения')
  return o
}

// ---------- телефон ----------
export const digits = (s: string) => s.replace(/\D/g, '')
export function normPhone(s: string) {
  let d = digits(s)
  if (d.startsWith('8')) d = '7' + d.slice(1)
  if (d && !d.startsWith('7')) d = '7' + d
  return d.slice(0, 11)
}
/** Разделители добавляются только перед следующей цифрой — иначе стирание «залипает» */
export function fmtPhone(s: string) {
  const p = normPhone(s).slice(1)
  if (!normPhone(s)) return ''
  let r = '+7'
  if (p.length) r += ' (' + p.slice(0, 3)
  if (p.length > 3) r += ') ' + p.slice(3, 6)
  if (p.length > 6) r += '-' + p.slice(6, 8)
  if (p.length > 8) r += '-' + p.slice(8, 10)
  return r
}
export function matchClient(c: Client, q: string) {
  const d = digits(q)
  return c.name.toLowerCase().includes(q.trim().toLowerCase()) || (d.length >= 3 && c.phone.includes(d))
}

// ---------- сертификаты ----------
/** «2026-1», «2026 0001», «2026/1» → «2026-0001» */
export function normCert(s: string) {
  const t = s.trim().toUpperCase()
  const m = t.match(/^(\d{4})\D*(\d+)$/)
  return m ? `${m[1]}-${pad(+m[2], 4)}` : t
}
export function nextCertNumber(numbers: string[], year: number) {
  const max = Math.max(0, ...numbers.filter(n => n.startsWith(year + '-')).map(n => parseInt(n.slice(5)) || 0))
  return `${year}-${pad(max + 1, 4)}`
}

export type CertState = 'active' | 'booked' | 'used' | 'expired'
/** Сертификат держат только записи «записана» и «пришла»; отмена или «не пришла» освобождают его. */
export function certInfo(c: Cert, visits: Visit[], on = today()): { state: CertState; visit?: Visit } {
  const mine = visits.filter(v => v.certNumber === c.number)
  const visit = mine.find(v => v.status === 'came') ?? mine.find(v => v.status === 'booked')
  if (visit) return { state: visit.status === 'came' ? 'used' : 'booked', visit }
  return { state: c.expires && c.expires < on ? 'expired' : 'active' }
}

/** Причина, по которой нельзя записать по сертификату, или null. selfId — редактируемая запись. */
export function certProblem(c: Cert | undefined, number: string, visits: Visit[], clients: Client[], date: string, selfId?: number): string | null {
  if (!c) return `Сертификата № ${number} нет в реестре`
  const { state, visit } = certInfo(c, visits.filter(v => v.id !== selfId), date)
  const who = visit && (clients.find(x => x.id === visit.clientId)?.name ?? 'клиент удалён')
  if (state === 'used') return `Сертификат № ${c.number} уже использован: ${who}, ${fmtDate(visit!.date)}`
  if (state === 'booked') return `По сертификату № ${c.number} уже есть запись: ${who}, ${fmtDate(visit!.date)} в ${visit!.time}`
  if (state === 'expired') return c.expires < today()
    ? `Срок сертификата № ${c.number} истёк ${fmtDate(c.expires)}`
    : `Сертификат № ${c.number} действует до ${fmtDate(c.expires)} — это раньше даты записи`
  return null
}

// ---------- деньги ----------
/** Выручка по дням — из сумм в карточках клиентов: дата → [{ клиент, сумма }] */
export function dayRevenue(clients: Client[]) {
  const m = new Map<string, { c: Client; sum: number }[]>()
  for (const c of clients) for (const [date, sum] of Object.entries(c.payments ?? {}))
    if (sum > 0) m.set(date, [...(m.get(date) ?? []), { c, sum }])
  return m
}
export const total = (xs: number[]) => xs.reduce((s, x) => s + x, 0)

// ---------- резервные копии ----------
export const APP = 'crm-kosmetolog'
export interface Backup { app: string; version: number; exportedAt: string; clients: Client[]; services: Service[]; visits: Visit[]; certs: Cert[]; recs?: Rec[]; server?: { url: string; key: string } }
const KEYS = ['clients', 'services', 'visits', 'certs'] as const

export function parseBackup(text: string): Backup {
  let o: any
  try { o = JSON.parse(text) } catch { throw new Error('Файл повреждён или это не резервная копия') }
  if (o?.app !== APP || KEYS.some(k => !Array.isArray(o[k]) || o[k].some((x: any) => typeof x?.id !== 'number')))
    throw new Error('Это не резервная копия этого приложения')
  return o
}
