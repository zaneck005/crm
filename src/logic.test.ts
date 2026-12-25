import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { certInfo, certProblem, chatLink, clientHistory, consentLink, matchConsent, dayRevenue, firstName, flowWords, greeting, recKinds, lastRemind, setRemind, recallItems, recallList, recallText, agoText, removeDay, fmtPhone, total, nextCertNumber, normCert, normPhone, parseBackup, photoHeader, photoOwner, photoSets } from './logic.ts'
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

test('кого пора позвать: сроки', () => {
  const p = (name: string, date?: string, remind?: Proc['remind']): Proc => ({ name, prep: '', date, remind })
  const due = (procs: Proc[], on: string) => recallItems(procs, on).map(x => `${x.kind} ${x.name} ${x.due}`)
  const botox = p('Ботокс', '2026-12-01', '14d')
  assert.deepEqual(due([botox], '2026-12-14'), [])
  assert.deepEqual(due([botox], '2026-12-15'), ['correction Ботокс 2026-12-15'])
  assert.deepEqual(due([botox], '2027-03-01'), ['repeat Ботокс 2026-12-15'], 'на коррекцию уже поздно')
  assert.deepEqual(due([botox, p('Коррекция ботокс', '2026-12-15', '3m')], '2026-12-20'), [], 'пришла на коррекцию')
  assert.deepEqual(due([botox, p('Коррекция ботокс', '2026-12-15', '3m')], '2027-03-15'), ['repeat Коррекция ботокс 2027-03-15'])
  assert.deepEqual(due([p('Коррекция ботокс', '2026-12-15', '3m'), botox], '2026-12-20'), [], 'порядок записей не важен')
  assert.deepEqual(due([botox, p('Губы', '2026-12-14', '6m')], '2026-12-15'), ['correction Ботокс 2026-12-15'], 'другая процедура срок не сбрасывает')
  assert.deepEqual(due([botox, p('Ботокс', '2026-12-30')], '2026-12-20'), [], 'записана на будущее')
  assert.deepEqual(due([p('Био', '2026-12-01', '')], '2028-01-01'), [], 'не напоминать')
  assert.deepEqual(due([p('Био', '2026-12-01'), p('Ботокс', undefined, '7d')], '2028-01-01'), [], 'срок не выбран или нет даты')
  assert.deepEqual(due([p('Био', '2026-12-01', '2027-02-14')], '2027-02-13'), [], 'точная дата')
  assert.deepEqual(due([p('Био', '2026-12-01', '2027-02-14')], '2027-02-14'), ['repeat Био 2027-02-14'])
  assert.deepEqual(setRemind([p('Ботокс', '2026-01-01', '7d'), botox, p('Губы', '2026-12-01', '1m')], botox, '6m').map(x => x.remind), ['7d', '6m', '1m'])
})

test('кого пора позвать: прошлый выбор срока', () => {
  const cs = [
    { procedures: [{ name: 'Ботокс', prep: '', date: '2026-12-10', remind: '14d' }, { name: 'Губы', prep: '', date: '2026-12-10', remind: '' }] },
    { procedures: ['Ботокс', { name: 'Ботокс', prep: '', date: '2026-11-01', remind: '3m' }, { name: 'Ботокс', prep: '', date: '2026-12-20' }, { name: 'Ботокс', prep: '', date: '2026-12-21', remind: '2027-02-14' }] },
  ] as Client[]
  assert.equal(lastRemind(cs, 'Ботокс'), '14d')
  assert.equal(lastRemind(cs, 'Губы'), '', '«не напоминать» тоже выбор')
  assert.equal(lastRemind(cs, 'Био'), undefined)
})

test('кого пора позвать: список, отложенные, сертификаты', () => {
  const on = '2026-12-25'
  const P = (name: string, date: string): Proc => ({ name, prep: '', date, remind: '3m' })
  const c = (id: number, p: Partial<Client>): Client => ({ id, name: 'Клиент ' + id, phone: '', contra: '', procedures: [P('Ботокс', '2026-08-01')], ...p })
  const run = (cs: Client[], vs: Visit[] = []) => { const r = recallList(cs, vs, on); return [r.rows.map(x => x.c.id), r.paused.map(x => x.id)] }
  assert.deepEqual(run([c(1, {}), c(2, { procedures: [P('Ботокс', '2026-07-01')] })]), [[2, 1], []], 'дольше ждёт — выше')
  assert.deepEqual(run([c(1, { recall: { put: '2026-12-20', until: '2026-12-27' } })]), [[], [1]])
  assert.deepEqual(run([c(1, { recall: { put: '2026-12-18', until: '2026-12-25' } })]), [[1], []], 'срок откладывания вышел')
  assert.deepEqual(run([c(1, { recall: { put: '2026-07-20', until: '2027-07-27' } })]), [[1], []], 'после откладывания пришла снова')
  assert.deepEqual(run([c(1, { recall: { put: '2026-07-20', until: '' } })]), [[], [1]], 'насовсем')
  assert.deepEqual(run([c(1, {})], [visit({ service: 'Ботокс', status: 'came' })]), [[], []], 'была по сертификату')
  assert.deepEqual(run([c(1, {})], [visit({ service: 'Ботокс', status: 'cancelled' })]), [[1], []])
  const unset = recallList([c(1, {}), c(2, { procedures: ['Ботокс'] }), c(3, { procedures: [{ name: 'Био', prep: '', date: '2026-12-01' }] }), c(4, { procedures: [] })], [], on).unset
  assert.deepEqual(unset.map(x => x.id), [2, 3])
  const two = recallList([c(1, { recall: { wrote: '2026-12-24' }, procedures: [P('Ботокс', '2026-08-01'), P('Био', '2026-05-01')] })], [], on).rows
  assert.deepEqual(two.map(r => [r.items.map(x => x.name).join(), r.wrote]), [['Био,Ботокс', '2026-12-24']], 'одна строка на клиента')
})

test('кого пора позвать: тексты', () => {
  assert.equal(agoText('2026-12-25', '2026-12-25'), 'визит сегодня')
  assert.equal(agoText('2026-12-24', '2026-12-25'), 'визит 1 день назад')
  assert.equal(agoText('2026-12-12', '2026-12-25'), 'визит 13 дней назад')
  assert.equal(agoText('2026-12-11', '2026-12-25'), 'визит 2 недели назад')
  assert.equal(agoText('2026-10-26', '2026-12-25'), 'визит 8 недель назад')
  assert.equal(agoText('2026-10-25', '2026-12-25'), 'визит 2 месяца назад')
  assert.equal(agoText('2025-12-26', '2026-12-25'), 'визит 11 месяцев назад')
  assert.equal(recallText('correction', 'Иванова Анна'), 'Анна, здравствуйте! Подошло время коррекции. Когда вам удобно прийти?')
})
