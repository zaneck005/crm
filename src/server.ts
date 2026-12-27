/** Сервер согласий: страница клиента и приём ответов (папка server). Адрес и ключ — только в телефоне и в резервной копии */
export interface ConsentServer { url: string; key: string }

const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
/** Случайная строка; байты от 248 отбрасываются, чтобы все символы выпадали одинаково часто */
export function randomId(length: number) {
  let s = ''
  while (s.length < length) for (const b of crypto.getRandomValues(new Uint8Array(length))) if (b < 248 && s.length < length) s += B62[b % 62]
  return s
}

export function getServer(): ConsentServer | null {
  try { const s = JSON.parse(localStorage.consentServer); return s?.url && s?.key ? s : null } catch { return null }
}
export const setServer = (s: ConsentServer) => { localStorage.consentServer = JSON.stringify(s) }
export const serverName = (s: ConsentServer) => new URL(s.url).host

async function call<T>(s: ConsentServer, path: string, data: object): Promise<T> {
  let r: Response
  try {
    r = await fetch(`${s.url}/api/${path}`, {
      method: 'POST', body: JSON.stringify(data), signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', 'X-Key': s.key },
    })
  } catch { throw new Error('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.') }
  if (r.status === 403) throw new Error('Сервер подключён к другому телефону. Восстановите резервную копию с него.')
  if (!r.ok) throw new Error('Сервер не принял запрос. Попробуйте ещё раз.')
  return r.json()
}

/** «teloveti.ru» → подключённый сервер. Первый подключившийся телефон становится владельцем */
export async function connect(address: string): Promise<ConsentServer> {
  const host = address.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '')
  const local = /^localhost(:\d+)?$/.test(host)
  if (!local && !/^[^\s@:]+\.[^\s@:]+$/.test(host)) throw new Error('Введите адрес, например teloveti.ru')
  // ключ запоминаем до запроса: если ответ потеряется, повтор пройдёт с тем же ключом
  const s = { url: new URL((local ? 'http://' : 'https://') + host).origin, key: (localStorage.consentKey ??= randomId(43)) as string }
  await call(s, 'connect', {})
  return s
}
export const createLink = (s: ConsentServer, id: string, proc: string) => call(s, 'create', { id, proc })
export const deleteLinks = (s: ConsentServer, ids: string[]) => call(s, 'delete', { ids })
export const fetchSigned = async (s: ConsentServer, ids: string[]) =>
  (await call<{ signed: Record<string, { date: string; text: string }> }>(s, 'signed', { ids })).signed
/** Анкеты здоровья: после сохранения в телефоне ответ с сервера стирается (anketaSaved) */
export const createAnketa = (s: ConsentServer, id: string) => call<{ sent?: boolean }>(s, 'anketa/create', { id })
export const deleteAnketas = (s: ConsentServer, ids: string[]) => call(s, 'anketa/delete', { ids })
export const anketaSaved = (s: ConsentServer, ids: string[]) => call(s, 'anketa/saved', { ids })
export const fetchAnketas = async (s: ConsentServer, ids: string[]) =>
  (await call<{ answers: Record<string, { date: string; yes: number; risks: string[]; text: string }> }>(s, 'anketa/answers', { ids })).answers
