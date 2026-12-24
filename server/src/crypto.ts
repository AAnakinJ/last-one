import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'

const N = 32768, R = 8, P = 1
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))))

// Chaque calcul prend 32 Mo : on en limite le nombre simultané pour ne pas saturer la machine.
let running = 0
const waiting: (() => void)[] = []
async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (running >= 3) await new Promise<void>(r => waiting.push(r))
  else running++
  try {
    return await job()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('base64url')}.${(await limited(() => derive(password, salt))).toString('base64url')}`
}
const DUMMY = `${randomBytes(16).toString('base64url')}.${randomBytes(32).toString('base64url')}`
/** Même durée que le compte existe ou non. */
export async function checkPassword(password: string, stored: string | null) {
  const [salt, hash] = (stored ?? DUMMY).split('.')
  const got = await limited(() => derive(password, Buffer.from(salt!, 'base64url')))
  return timingSafeEqual(got, Buffer.from(hash!, 'base64url')) && stored !== null
}
export const randomToken = () => randomBytes(32).toString('base64url')
export const randomCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0')
export const sha = (s: string) => createHash('sha256').update(s).digest('base64url')
export const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
