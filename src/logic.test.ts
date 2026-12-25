import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { certInfo, certProblem, chatLink, clientHistory, consentLink, matchConsent, dayRevenue, firstName, flowWords, greeting, recKinds, cardKind, cardText, lastProcs, lastRemind, moveRecall, patchLast, recallList, showDate, expectText, agoText, removeDay, fmtPhone, total, nextCertNumber, normCert, normPhone, parseBackup, photoHeader, photoOwner, photoSets } from './logic.ts'
import type { Cert, Client, Photo, Proc, Visit } from './db'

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

test('обращение на картинке', () => {
  assert.equal(firstName('Анна Иванова'), 'Анна')
  assert.equal(firstName('Иванова Анна'), 'Анна')
  assert.equal(firstName('Ева Смирнова'), 'Ева')
  assert.equal(firstName('  '), '')
  assert.equal(greeting('botox', 'Анна').bold, 'Анна, здравствуйте!')
  assert.match(greeting('lips', '').text, /^В/)
  assert.deepEqual(flowWords('аа бб вв', 5, 3, s => s.length), ['аа', 'бб вв'])
  assert.deepEqual(flowWords('аа бб', 5, 5, s => s.length), ['', 'аа бб'])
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

const P = (name: string, date?: string, remind?: Proc['remind'], reminded?: string): Proc => ({ name, prep: '', date, remind, reminded })
const C = (id: number, procedures: (Proc | string)[], p: Partial<Client> = {}): Client => ({ id, name: 'Клиент ' + id, phone: '', contra: '', procedures, ...p })
const recall = (cs: Client[], on: string, vs: Visit[] = []) => recallList(cs, vs, on).rows.map(r => `${r.group} ${r.c.id} ${r.items.map(x => x.name).join('+')}`)

test('кого пора позвать: выбранные даты', () => {
  const due = (procs: Proc[], on: string) => recall([C(1, procs)], on)
  const botox = P('Ботокс', '2026-12-01', '14d') // ждём 15.12, показываем за 3 дня
  assert.deepEqual(due([botox], '2026-12-11'), [])
  assert.deepEqual(due([botox], '2026-12-12'), ['asked 1 Ботокс'])
  assert.equal(showDate({ ...botox, date: '2026-12-01', remind: '7d' }), '2026-12-05')
  const fix = P('Коррекция ботокс', '2026-12-15', '3m') // ждём 15.03, показываем за неделю
  assert.deepEqual(due([botox, fix], '2026-12-20'), [], 'пришла на коррекцию')
  assert.deepEqual(due([fix, botox], '2026-12-20'), [], 'порядок записей не важен')
  assert.deepEqual(due([botox, fix], '2027-03-07'), [])
  assert.deepEqual(due([botox, fix], '2027-03-08'), ['asked 1 Коррекция ботокс'])
  assert.deepEqual(due([botox, P('Губы', '2026-12-14', '6m')], '2026-12-15'), ['asked 1 Ботокс'], 'другая процедура дату не сбрасывает')
  assert.deepEqual(due([botox, P('Ботокс', '2026-12-30')], '2026-12-20'), [], 'записана на будущее')
  assert.deepEqual(due([P('Био', '2026-12-25', '2026-12-26')], '2026-12-25'), ['asked 1 Био'], 'до точной даты меньше недели — сразу')
  assert.deepEqual(due([P('Био', '2026-12-01', '2027-02-14')], '2027-02-06'), [], 'точная дата')
  assert.deepEqual(due([P('Био', '2026-12-01', '2027-02-14')], '2027-02-07'), ['asked 1 Био'])
  assert.deepEqual(recall([C(1, [P('Био', '2026-08-01', '3m'), P('Губы', '2026-05-01', '3m')]), C(2, [P('Био', '2026-04-01', '3m')])], '2026-12-25'), ['asked 2 Био', 'asked 1 Губы+Био'], 'дольше ждёт — выше')
  assert.deepEqual(patchLast([P('Ботокс', '2026-01-01', '7d'), botox, P('Губы', '2026-12-01', '1m')], botox, { remind: '6m' }).map(x => x.remind), ['7d', '6m', '1m'])
})

test('кого пора позвать: отложили', () => {
  const one = (p: Proc, on: string) => recall([C(1, [p])], on)
  const later = { ...P('Био', '2026-09-20', '3m'), later: '2027-01-01' }
  assert.deepEqual(one(later, '2026-12-31'), [], 'на неделю — значит неделю не показывать')
  assert.deepEqual(one(later, '2027-01-01'), ['asked 1 Био'])
  const long = { ...P('Био', '2026-01-01'), later: '2027-01-01' }
  assert.deepEqual(one(long, '2026-12-31'), [])
  assert.deepEqual(one(long, '2027-01-01'), ['asked 1 Био'], 'дату возврата выбрал администратор')
  assert.deepEqual(one({ ...long, remind: '' }, '2027-01-01'), [], 'больше не звать')
})

test('кого пора позвать: давно не были', () => {
  const on = '2026-12-25'
  assert.deepEqual(recall([C(1, [P('Био', '2026-06-25')]), C(2, [P('Био', '2026-06-26')])], on), ['long 1 Био'], 'полгода')
  assert.deepEqual(recall([C(1, [P('Био', '2026-01-01'), P('Губы', '2026-12-01')])], on), [], 'недавно были на другой процедуре')
  assert.deepEqual(recall([C(1, [P('Био', '2026-01-01', '')])], on), [], 'не напоминать')
  assert.deepEqual(recall([C(1, [P('Био', '2026-01-01'), P('Губы', '2026-01-01', '2027-02-01')])], on), [], 'дата назначена на будущее')
  assert.deepEqual(recall([C(1, [P('Био', '2026-01-01')])], on, [visit({ service: 'Губы', status: 'came' })]), [], 'была по сертификату')
  assert.deepEqual(recall([C(1, [P('Био', '2026-01-01')])], on, [visit({ status: 'cancelled' })]), ['long 1 Био'])
  const { unset } = recallList([C(1, [P('Био', '2026-01-01')]), C(2, ['Ботокс']), C(3, [P('Био', '2026-12-01')]), C(4, [])], [], on)
  assert.deepEqual(unset.map(x => x.id), [2, 3])
})

test('кого пора позвать: уже напомнили', () => {
  const one = (p: Proc, on: string) => recall([C(1, [p])], on)
  const p = P('Био', '2026-09-01', '3m', '2026-11-25') // ждём 01.12, напомнили за 6 дней
  assert.deepEqual(one(p, '2026-11-25'), ['reminded 1 Био'])
  assert.deepEqual(one(p, '2026-12-01'), ['reminded 1 Био'], 'в саму дату снова не предлагаем')
  assert.deepEqual(one(p, '2026-12-24'), ['reminded 1 Био'])
  assert.deepEqual(one(p, '2026-12-25'), ['asked 1 Био'], 'через месяц — снова в списке')
  assert.deepEqual(one({ ...p, reminded: '2026-11-10' }, '2026-11-24'), ['reminded 1 Био'], 'напомнили ещё до появления в списке')
  assert.deepEqual(one({ ...p, later: '2026-12-02' }, '2026-12-01'), [])
  assert.deepEqual(one({ ...p, later: '2026-12-02' }, '2026-12-02'), ['asked 1 Био'], 'отложили на неделю — это важнее месяца')
  assert.deepEqual(one(P('Био', '2026-01-01', undefined, '2026-12-20'), '2026-12-25'), ['reminded 1 Био'])
  assert.deepEqual(recall([C(1, [p, P('Губы', '2026-09-05', '3m')])], '2026-12-20'), ['asked 1 Губы'], 'осталось то, о чём ещё не напоминали')
})

test('кого пора позвать: перенос из прежней версии', () => {
  const old = (recall: Client['recall'], p = P('Ботокс', '2026-12-01', '14d')) => { const c = moveRecall(C(1, [p], { recall })); const l = lastProcs(c.procedures as Proc[])[0]; return [l.remind, l.later, l.reminded, 'recall' in c] }
  assert.deepEqual(old({ put: '2026-12-16', until: '2026-12-23' }), ['14d', '2026-12-23', undefined, false])
  assert.deepEqual(old({ put: '2026-12-16', until: '' }), ['', undefined, undefined, false])
  assert.deepEqual(old({ wrote: '2026-12-16' }), ['14d', undefined, '2026-12-16', false])
  assert.deepEqual(old({ put: '2026-11-16', until: '2026-12-23', wrote: '2026-11-16' }), ['14d', undefined, undefined, false], 'после этого была на приёме')
  assert.deepEqual(moveRecall(C(1, ['Ботокс'])), C(1, ['Ботокс']))
})

test('кого пора позвать: прошлый выбор', () => {
  const cs = [
    C(1, [P('Ботокс', '2026-12-10', '14d'), P('Губы', '2026-12-10', '')]),
    C(2, ['Ботокс', P('Ботокс', '2026-11-01', '3m'), P('Ботокс', '2026-12-20'), P('Ботокс', '2026-12-21', '2027-02-14')]),
  ]
  assert.equal(lastRemind(cs, 'Ботокс'), '14d')
  assert.equal(lastRemind(cs, 'Губы'), undefined, '«не напоминать» следующему клиенту не подставляем')
})

test('кого пора позвать: тексты', () => {
  assert.equal(agoText('2026-12-25', '2026-12-25'), 'визит сегодня')
  assert.equal(agoText('2026-12-24', '2026-12-25'), 'визит 1 день назад')
  assert.equal(agoText('2026-12-12', '2026-12-25'), 'визит 13 дней назад')
  assert.equal(agoText('2026-12-11', '2026-12-25'), 'визит 2 недели назад')
  assert.equal(agoText('2026-10-26', '2026-12-25'), 'визит 8 недель назад')
  assert.equal(agoText('2026-10-25', '2026-12-25'), 'визит 2 месяца назад')
  assert.equal(agoText('2025-12-26', '2026-12-25'), 'визит 11 месяцев назад')
  assert.equal(expectText('2026-12-26', '2026-12-25'), 'ждём 26 декабря')
  assert.equal(expectText('2026-12-25', '2026-12-25'), 'ждём 25 декабря')
  assert.equal(expectText('2026-12-20', '2026-12-25'), 'ждали 20 декабря')
  const last = (name: string) => ({ ...P(name), date: '2026-12-01' })
  assert.equal(cardKind(last('Ботокс'), '2027-01-30'), 'correction')
  assert.equal(cardKind(last('Ботокс'), '2027-01-31'), 'long', 'на коррекцию уже поздно')
  assert.equal(cardKind(last('Коррекция губ'), '2026-12-20'), 'long')
  assert.equal(cardText('correction', 'Анна'), 'Анна, здравствуйте! Когда вам удобно прийти?')
  assert.match(cardText('long', ''), /^Здравствуйте! /)
  assert.equal(chatLink('wa', '79990000001', 'Да?'), 'https://wa.me/79990000001?text=' + encodeURIComponent('Да?'))
})
