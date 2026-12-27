import type { Anketa, Cert, Client, Consent, Photo, Proc, Rec, Service, Visit } from './db'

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
  return { procedures: left, payments: rest, visitDate: lastDay(left, rest) }
}
const lastDay = (procs: Proc[], payments: Record<string, number>) =>
  [...procs.map(p => p.date ?? ''), ...Object.keys(payments)].filter(Boolean).sort().pop() ?? ''

/** Исправить приём за день date: новые процедуры, дата и сумма. Если на новую дату приём уже есть, они объединяются */
export function editDay(procs: Proc[], payments: Record<string, number> = {}, date: string, to: { date: string; procs: Proc[]; sum: number }) {
  const r = removeDay(procs, payments, date)
  const procedures = [...r.procedures, ...to.procs.map(p => ({ ...p, date: to.date }))]
  const sums = { ...r.payments }
  if (to.date && to.sum > 0) sums[to.date] = (sums[to.date] ?? 0) + to.sum
  return { procedures, payments: sums, visitDate: lastDay(procedures, sums) }
}

/** Чего не хватает в новом приёме: «препарат, стоимость» или ''. Коррекция бывает бесплатной, поэтому сумму для неё не спрашиваем */
export function missing(procs: Proc[], sum: number) {
  const noPrep = procs.filter(p => !p.prep).map(p => p.name)
  const free = procs.length > 0 && procs.every(p => p.name.startsWith('Коррекция'))
  return [
    noPrep.length > 0 && 'препарат' + (procs.length > 1 ? ` (${[...new Set(noPrep)].join(', ')})` : ''),
    !(sum > 0) && !free && 'стоимость',
  ].filter(Boolean).join(', ')
}

/** Подписано ли согласие на все процедуры приёма. У согласий, отправленных отдельно от приёма, даты приёма нет: их берём за последние 30 дней до него */
export const hasConsent = (list: Consent[], date: string, names: string[]) =>
  names.every(n => list.some(x => x.text && x.proc.split(', ').includes(n) && (x.day ? x.day === date : x.sent >= addDays(date, -30))))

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
export function chatLink(app: 'wa' | 'tg', phone: string) {
  const p = normPhone(phone)
  if (p.length !== 11) return null
  return app === 'wa' ? 'https://wa.me/' + p : 'https://t.me/+' + p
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
export const anketaText = (link: string) =>
  'Здравствуйте! Перед процедурой, пожалуйста, ответьте на вопросы о здоровье и нажмите «Отправить анкету».\n\n' + link
/** Последняя полученная анкета: её ответы показываем как предупреждение */
export const lastAnketa = (c: { anketas?: Anketa[] }) => (c.anketas ?? []).filter(x => x.text).pop()
export const hasRisk = (c: Client) => !!c.contra || !!lastAnketa(c)?.risks?.length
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
const NAMES = new Set(`агата агния аида айгуль алевтина александра алена алеся алина алиса алла алсу альбина амина анастасия ангелина анжела анжелика анна антонина
 анфиса ариана арина ася аэлита белла богдана валентина валерия варвара василиса венера вера вероника виктория виолетта владислава галина гульнара дана дарина дария
 дарья диана дина ева евгения евдокия екатерина елена елизавета жанна зарина зинаида злата зоя изабелла илона инга инесса инна ирина камилла карина катя каролина кира
 клавдия кристина ксения лада лариса лейла лиана лидия лилия лина линда лия любовь людмила майя маргарита марианна марина мария марта марьяна марья мила милана милена мирослава
 надежда наиля наталия наталья настя ника нина нелли оксана олеся ольга полина раиса регина рената римма роза роксана руслана сабина светлана снежана софия софья стефания
 таисия тамара татьяна таня ульяна фатима фаина эвелина элеонора элина элла эльвира эльмира эмилия эмма юлиана юлия юля яна ярослава
 александр алексей анатолий андрей антон артем артур борис вадим валентин валерий василий виктор виталий владимир владислав вячеслав геннадий георгий глеб григорий даниил
 денис дмитрий евгений егор иван игорь илья кирилл константин лев леонид максим марат марк михаил никита николай олег павел петр роман руслан сергей станислав степан тимур федор эдуард юрий ярослав`.split(/\s+/))
const isName = (w: string) => NAMES.has(w.toLowerCase().replace(/ё/g, 'е'))
const PATRONYMIC = /.(вна|ична|инична|вич|ьич)$/i
const SURNAME = /.(ов|ев|ёв|ин|ын|ова|ева|ёва|ина|ына|ск(ий|ая)|цк(ий|ая)|ко|ук|юк|ян|дзе|швили|ых|их)$/i
/** Имя для обращения, без фамилии и отчества, в каком бы порядке их ни записали. Записана одна фамилия — пусто */
export function firstName(full: string) {
  const w = full.trim().split(/\s+/).filter(x => !PATRONYMIC.test(x) || isName(x))
  return w.find(isName) ?? w.find(x => !SURNAME.test(x)) ?? ''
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
const fold = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
/** Поиск по словам имени в любом порядке («е» и «ё» равны) или по части телефона, хоть с 8 в начале */
export function matchClient(c: Client, q: string) {
  const words = fold(q).split(/\s+/).filter(Boolean), d = digits(q)
  return words.every(w => fold(c.name).includes(w))
    || (d.length >= 3 && !/\p{L}/u.test(q) && (c.phone.includes(d) || (d[0] === '8' && c.phone.startsWith('7' + d.slice(1)))))
}
/** Другой клиент с тем же полным телефоном */
export const samePhone = (clients: Client[], phone: string, selfId?: number) =>
  phone.length === 11 ? clients.find(c => c.phone === phone && c.id !== selfId) : undefined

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
