import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { certInfo, certProblem, chatLink, clientHistory, consentLink, matchConsent, dayRevenue, recKinds, editDay, consentGap, consentState, hasConsent, matchClient, fmtLong, visitsLabel, noSum, missing, samePhone, removeDay, fmtPhone, total, nextCertNumber, normCert, normPhone, parseBackup, photoHeader, photoOwner, photoSets } from './logic.ts'
import type { Cert, Client, Photo, Visit } from './db'

const cert: Cert = { id: 1, number: '2026-0001', owner: 'Ольга', phone: '79990000000', service: 'Чистка', amount: 3000, issued: '2026-01-01', expires: '2099-12-31', buyer: '', notes: '' }
const clients = [{ id: 1, name: 'Анна' }] as Client[]
const visit = (p: Partial<Visit>): Visit => ({ id: 1, clientId: 1, date: '2026-12-20', time: '10:00', service: '', price: 1000, preps: [], notes: '', status: 'booked', payment: 'cert', certNumber: '2026-0001', ...p })

test('сертификат: один сертификат — один визит', () => {
  assert.equal(certProblem(cert, cert.number, [], clients, '2026-12-25'), null)
  assert.match(certProblem(undefined, '2026-0009', [], clients, '2026-12-25')!, /нет в реестре/)
  assert.match(certProblem(cert, cert.number, [visit({})], clients, '2026-12-25')!, /уже есть запись: Анна, 20\.12\.2026 в 10:00/)
  assert.equal(certProblem(cert, cert.number, [visit({})], clients, '2026-12-25', 1), null, 'своя запись не мешает')
  assert.match(certProblem(cert, cert.number, [visit({ status: 'came' })], clients, '2026-12-25')!, /использован: Анна, 20\.12\.2026/)
  assert.equal(certProblem(cert, cert.number, [visit({ status: 'cancelled' })], clients, '2026-12-25'), null, 'отмена освобождает')
  assert.equal(certInfo(cert, [visit({ status: 'cancelled' })]).state, 'active')
  assert.equal(certInfo(cert, [visit({ status: 'came' })]).state, 'used')
  assert.equal(certInfo({ ...cert, expires: '2020-01-01' }, []).state, 'expired')
  assert.match(certProblem({ ...cert, expires: '2020-01-01' }, cert.number, [], clients, '2026-12-25')!, /истёк/)
  assert.match(certProblem({ ...cert, expires: '2099-01-01' }, cert.number, [], clients, '2099-02-01')!, /раньше даты записи/)
})

test('номера сертификатов', () => {
  assert.equal(normCert(' 2026-1 '), '2026-0001')
  assert.equal(nextCertNumber(['2026-0001', '2026-0007', '2025-0099'], 2026), '2026-0008')
  assert.equal(nextCertNumber([], 2027), '2027-0001')
})

test('телефон', () => {
  assert.equal(normPhone('8 (999) 123-45-67'), '79991234567')
  assert.equal(normPhone('9991234567'), '79991234567')
  assert.equal(fmtPhone('79991234567'), '+7 (999) 123-45-67')
  assert.equal(fmtPhone('7999'), '+7 (999')
  assert.equal(fmtPhone(''), '')
})

test('выручка', () => {
  const cs = [{ id: 1, name: 'А', payments: { '2026-12-01': 3000, '2026-12-02': 0 } }, { id: 2, name: 'Б', payments: { '2026-12-01': 2000 } }, { id: 3, name: 'В' }] as unknown as Client[]
  const r = dayRevenue(cs)
  assert.deepEqual([...r.keys()], ['2026-12-01'])
  assert.equal(total(r.get('2026-12-01')!.map(x => x.sum)), 5000)
})

test('резервная копия', () => {
  assert.throws(() => parseBackup('мусор'), /повреждён/)
  assert.throws(() => parseBackup('{"app":"другое"}'), /не резервная копия/)
  const ok = parseBackup(JSON.stringify({ app: 'crm-kosmetolog', version: 1, exportedAt: '', clients: [{ id: 1 }], services: [], visits: [], certs: [] }))
  assert.equal(ok.clients.length, 1)
})

test('история приёмов', () => {
  const v = (date: string, status = 'came') => ({ date, status, preps: [] }) as never
  const h = clientHistory([{ name: 'Губы', prep: 'Стилаж', date: '2026-01-05' }, { name: 'Ботокс', prep: '' }],
    [v('2026-03-01'), v('2026-01-05'), v('2026-02-01', 'cancelled')])
  assert.deepEqual(h.map(x => x.date), ['2026-03-01', '2026-01-05', ''])
  assert.equal(clientHistory([], [], { '2026-04-01': 500 })[0].sum, 500)
  assert.equal(h[1].procs.length + h[1].visits.length, 2)
})

test('удаление приёма', () => {
  const procs = [{ name: 'Губы', prep: '', date: '2026-01-05' }, { name: 'Ботокс', prep: '', date: '2026-02-01' }, { name: 'Био', prep: '' }]
  const r = removeDay(procs, { '2026-02-01': 5000, '2026-01-05': 3000 }, '2026-02-01')
  assert.deepEqual(r.procedures.map(p => p.name), ['Губы', 'Био'])
  assert.deepEqual(r.payments, { '2026-01-05': 3000 })
  assert.equal(r.visitDate, '2026-01-05')
  assert.equal(removeDay(procs, {}, '').procedures.length, 2)
})

test('кнопка рекомендации: процедура с картинкой и любой препарат', () => {
  assert.deepEqual(recKinds([{ name: 'Ботокс', prep: '' }]), [])
  assert.deepEqual(recKinds([{ name: 'Ботокс', prep: 'Диспорт' }]), ['botox'])
  assert.deepEqual(recKinds([{ name: 'Губы', prep: 'Стилаж' }, { name: 'Био', prep: 'Принетс' }]), ['lips', 'bio'])
  assert.deepEqual(recKinds([{ name: 'Липолитик', prep: 'Стройность' }]), ['lipo'])
  assert.deepEqual(recKinds([{ name: 'Коррекция губ', prep: 'Стилаж' }, { name: 'Губы', prep: ' ' }]), ['lips'])
  assert.deepEqual(recKinds([{ name: 'Коррекция ботокс', prep: 'Диспорт' }, { name: 'Ботокс', prep: 'RF' }]), ['botox'], 'одна картинка, а не две')
  assert.deepEqual(recKinds([{ name: 'Коррекция ботокс', prep: '' }, { name: 'Другое', prep: 'RF' }]), [])
})

test('чат по номеру', () => {
  assert.equal(chatLink('wa', '79991234567'), 'https://wa.me/79991234567')
  assert.equal(chatLink('tg', '8 (999) 123-45-67'), 'https://t.me/+79991234567')
  assert.equal(chatLink('wa', '7'), null)
  assert.equal(chatLink('tg', '7999123'), null)
})

test('согласие: короткая ссылка читается страницей клиента, старая тоже', async () => {
  const html = readFileSync(new URL('../public/consent.html', import.meta.url), 'utf8')
  const src = html.slice(html.indexOf('const PROCS'), html.lastIndexOf("  document.querySelectorAll('.proc')"))
  const read = (hash: string) => new Function('location', 'window', src + '}\nreadLink(); return { proc, phone, code, PROCS }')({ hash }, {})
  const u = new URL(consentLink('https://example.com/crm/consent', [1, 2], '8 (900) 000-00-05', '0012-0034'))
  assert.equal(u.search, '')
  assert.ok(u.hash.length <= 13, u.hash)
  const { PROCS, ...got } = read(u.hash)
  assert.deepEqual(got, { proc: 'Коррекция ботокс, Губы', phone: '79000000005', code: '0012-0034' })
  assert.deepEqual(PROCS, Object.keys((await import('./db.ts')).PROCEDURES), 'список на странице совпадает с приложением')
  const old = read('#' + new URLSearchParams({ p: 'Губы', n: '1234-5678', w: '79990000000' }))
  assert.deepEqual([old.proc, old.phone, old.code], ['Губы', '79990000000', '1234-5678'])
  for (const bad of ['', '#', '#abc', '#zzzzzzzzzzzzzzzz']) assert.equal(read(bad).phone, '')
})

test('согласие: принимается только полный ответ этого клиента', () => {
  const anna = { id: 1, name: 'Анна', consents: [{ code: '1111-2222', proc: 'Губы', sent: '2026-12-25' }] } as Client
  const olga = { id: 2, name: 'Ольга', consents: [{ code: '3333-4444', proc: 'Губы', sent: '2026-12-25' }] } as Client
  const all = [anna, olga]
  const msg = (code: string, proc = 'Губы', ticks = 4) =>
    `Согласие\nНомер согласия: ${code}\n\nФИО: Иванова Анна\nПроцедура: ${proc}\nДата: 25.12.2026, 12:00\n` + '✅ пункт\n'.repeat(ticks)
  assert.deepEqual(matchConsent(msg('1111-2222'), anna, all), { index: 0, text: msg('1111-2222').trim() })
  const err = (t: string, c = anna) => (matchConsent(t, c, all) as { error: string }).error
  assert.match(err('Привет'), /не похоже/)
  assert.match(err(msg('3333-4444')), /другого клиента: Ольга/)
  assert.match(err(msg('9999-9999')), /не отправляли/)
  assert.match(err(msg('1111-2222', 'Био')), /другая процедура: Био/)
  assert.match(err(msg('1111-2222', 'Губы', 3)), /не все пункты/)
  assert.match(err(msg('1111-2222'), { ...anna, consents: [{ ...anna.consents![0], got: '2026-12-25', text: 'x' }] }), /уже сохранено/)
})

test('фото: собираются по процедуре и дате, новые сверху', () => {
  const p = (id: string, proc: string, start: string, kind: Photo['kind'], at: string) => ({ id, clientId: 1, proc, start, kind, date: start, at, image: '', thumb: '' })
  const sets = photoSets([
    p('c', 'Ботокс', '2026-12-10', 'after', '2026-12-24T10:00'), p('b', 'Ботокс', '2026-12-10', 'before', '2026-12-10T10:01'),
    p('a', 'Ботокс', '2026-12-10', 'before', '2026-12-10T10:00'), p('d', 'Губы', '2026-12-20', 'before', '2026-12-20T10:00'),
  ])
  assert.deepEqual(sets.map(s => [s.proc, s.before.map(x => x.id), s.after.map(x => x.id)]), [['Губы', ['d'], []], ['Ботокс', ['a', 'b'], ['c']]])
})

test('фото из копии не попадают к чужому клиенту', () => {
  const anna = { id: 1, name: 'Анна', phone: '79990000001' }, olga = { id: 2, name: 'Ольга', phone: '' }
  const owner = photoOwner([anna, olga], [{ ...anna, name: 'Анна Иванова' }, { id: 2, name: 'Вера', phone: '' }, { ...olga, id: 7 }])
  assert.equal(owner(1), 1, 'имя поправили, телефон тот же')
  assert.equal(owner(2), 7, 'под старым номером теперь другой человек')
  assert.equal(owner(3), undefined)
  assert.equal(photoOwner([olga], [{ id: 2, name: 'Вера', phone: '' }])(2), undefined)
  assert.throws(() => photoHeader('{"app":"crm-kosmetolog"}'), /не копия фото/)
})

test('исправление приёма', () => {
  const procs = [{ name: 'Губы', prep: 'Стилаж', date: '2026-01-05' }, { name: 'Ботокс', prep: 'RF', date: '2026-02-01' }]
  const pay = { '2026-01-05': 3000, '2026-02-01': 5000 }
  const a = editDay(procs, pay, '2026-02-01', { date: '2026-02-01', procs: [{ name: 'Био', prep: '' }], sum: 0 })
  assert.deepEqual(a.procedures, [procs[0], { name: 'Био', prep: '', date: '2026-02-01' }])
  assert.deepEqual(a.payments, { '2026-01-05': 3000 })
  assert.equal(a.visitDate, '2026-02-01')
  // перенос на день, где приём уже есть
  const b = editDay(procs, pay, '2026-02-01', { date: '2026-01-05', procs: [procs[1]], sum: 5000 })
  assert.deepEqual(b.payments, { '2026-01-05': 8000 })
  assert.deepEqual(b.procedures.map(p => p.date), ['2026-01-05', '2026-01-05'])
  assert.equal(b.visitDate, '2026-01-05')
})

test('кнопка «Отправить согласие»: есть ли подписанное', () => {
  const x = { code: '1', proc: 'Ботокс, Губы', sent: '2026-02-01', day: '2026-02-01', text: 'ок' }
  assert.equal(hasConsent([x], '2026-02-01', ['Губы']), true)
  assert.equal(hasConsent([x], '2026-02-01', ['Губы', 'Био']), false)
  assert.equal(hasConsent([x], '2026-05-01', ['Губы']), false) // новый приём — новое согласие
  assert.equal(hasConsent([{ ...x, text: undefined }], '2026-02-01', ['Губы']), false)
  assert.equal(hasConsent([{ ...x, day: undefined }], '2026-02-10', ['Губы']), true)
  assert.equal(hasConsent([{ ...x, proc: 'Коррекция губ' }], '2026-02-01', ['Губы']), false)
})

test('отметка согласия в списке клиентов — по последнему приёму', () => {
  const last = { date: '2026-12-20', procs: [{ name: 'Губы', prep: 'Стилаж' }, { name: 'Био', prep: '' }] }
  const sent = { code: '1', proc: 'Губы, Био', sent: '2026-12-20', day: '2026-12-20' }, signed = { ...sent, got: '2026-12-20', text: 'да' }
  assert.equal(consentState([], undefined), undefined) // приёмов ещё нет
  assert.equal(consentState([], { date: '2026-12-20', procs: [] }), undefined) // только сумма
  assert.equal(consentState(undefined, last), 'none')
  assert.equal(consentState([sent], last), 'sent')
  assert.equal(consentState([sent, signed], last), 'signed')
  const skip = { ...sent, code: 'skip-1', skip: true }
  assert.equal(consentState([sent, skip], last), 'skip') // администратор отметил, что согласие не нужно
  assert.equal(consentState([skip, signed], last), 'signed')
  assert.equal(consentState([skip], { ...last, date: '2026-12-27' }), 'none') // на новый приём решение не переносится
  assert.equal(consentState([skip], { ...last, procs: [{ name: 'Ботокс', prep: '' }] }), 'none') // процедуру поменяли
  assert.equal(consentState([{ ...signed, proc: 'Губы' }], last), 'none') // на вторую процедуру согласия нет
  assert.equal(consentState([{ ...signed, proc: 'Губы' }, { ...sent, proc: 'Био' }], last), 'sent')
  assert.equal(consentState([{ ...signed, day: '2026-06-01', sent: '2026-06-01' }], last), 'none') // подписано за прошлый приём
})

test('подписано на одну процедуру, а в приёме другая', () => {
  const x = { code: '1', proc: 'Коррекция ботокс', sent: '2026-12-27', day: '2026-12-27', text: 'да' }
  const last = (...n: string[]) => ({ date: '2026-12-27', procs: n.map(name => ({ name, prep: '' })) })
  assert.deepEqual(consentGap([x], last('Ботокс')), { missing: ['Ботокс'], other: ['Коррекция ботокс'] })
  assert.deepEqual(consentGap([x], last('Коррекция ботокс', 'Губы')), { missing: ['Губы'], other: [] })
  assert.deepEqual(consentGap([{ ...x, day: '2026-12-20', sent: '2026-12-20' }], last('Ботокс')), { missing: ['Ботокс'], other: [] }) // согласие с другого приёма
  assert.equal(consentState([x], last('Коррекция ботокс')), 'signed') // процедуру в приёме исправили
})

test('строка клиента: когда был, сколько визитов, указана ли сумма', () => {
  const on = '2026-12-27'
  assert.equal(fmtLong('2026-12-15', on), '15 декабря')
  assert.match(fmtLong('2025-12-20', on), /^20 декабря 2025/)
  assert.deepEqual([1, 2, 5, 21].map(visitsLabel), ['Всего 1 визит', 'Всего 2 визита', 'Всего 5 визитов', 'Всего 21 визит'])
  const p = (name: string) => ({ name, prep: '' })
  assert.equal(noSum([p('Ботокс')], 0), true)
  assert.equal(noSum([p('Ботокс')], 100), false)
  assert.equal(noSum([p('Коррекция ботокс')], 0), false) // бесплатная коррекция — не ошибка
  assert.equal(noSum([p('Коррекция ботокс'), p('Губы')], 0), true)
})

test('чего не хватает в новом приёме', () => {
  const p = (name: string, prep = '') => ({ name, prep })
  assert.equal(missing([p('Ботокс')], 0), 'препарат, стоимость')
  assert.equal(missing([p('Ботокс', 'Релатокс')], 5000), '')
  assert.equal(missing([p('Ботокс', 'Релатокс'), p('Губы')], 5000), 'препарат (Губы)')
  assert.equal(missing([p('Коррекция ботокс', 'Релатокс')], 0), '') // коррекция бывает бесплатной
  assert.equal(missing([p('Коррекция ботокс', 'Релатокс'), p('Губы', 'Стилаж')], 0), 'стоимость')
  assert.equal(missing([], 3000), '')
})

test('поиск клиента и одинаковые телефоны', () => {
  const c = { id: 1, name: 'Алёна Берёзкина', phone: '79000001001' } as Client
  for (const q of ['алена', 'Березкина Алёна', 'берез ал', '1001', '8900000', '+7 (900) 000-10', '8 (900) 000-10-01']) assert.ok(matchClient(c, q), q)
  for (const q of ['анна', 'Алёна Иванова', '1002', '8901']) assert.ok(!matchClient(c, q), q)
  assert.equal(samePhone([c], '79000001001')?.id, 1)
  assert.equal(samePhone([c], '79000001001', 1), undefined) // сам себе не двойник
  assert.equal(samePhone([{ ...c, phone: '7' }], '7'), undefined)
})
