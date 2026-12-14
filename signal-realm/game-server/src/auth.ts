import { randomBytes, randomUUID } from 'node:crypto'
import { SiweMessage } from 'siwe'
import { getAddress } from 'ethers'
import { SignJWT, jwtVerify } from 'jose'
import type { Request } from 'express'
export const production = process.env.NODE_ENV === 'production'
export const testMode = !production && process.env.REALM_TEST === '1'
export const chainId =
  process.env.XLAYER_NETWORK === 'testnet' ? 1952 : process.env.XLAYER_NETWORK === 'legacy' ? 195 : 196
export const origin = new URL(process.env.GAME_URL || 'http://127.0.0.1:' + (process.env.CLIENT_PORT || 5179))
  .origin
if (
  production &&
  (!process.env.GAME_URL ||
    !origin.startsWith('https://') ||
    !process.env.JWT_SECRET ||
    process.env.JWT_SECRET.length < 32)
)
  throw Error('Set HTTPS GAME_URL and a random JWT_SECRET of at least 32 characters')
const key = process.env.JWT_SECRET ? Buffer.from(process.env.JWT_SECRET) : randomBytes(48)
const admins = new Set(
  (process.env.ADMIN_WALLETS || '')
    .split(',')
    .filter(Boolean)
    .map((s) => getAddress(s.trim()).toLowerCase()),
)
export const isAdmin = (id: string) => admins.has(id)
const challenges = new Map<string, number>()
export function nonce(address: string) {
  const now = Date.now()
  for (const [s, e] of challenges) if (e <= now) challenges.delete(s)
  if (challenges.size > 3000) throw Error('Please retry later')
  const msg = new SiweMessage({
    address: getAddress(address),
    domain: new URL(origin).host,
    uri: origin,
    version: '1',
    chainId,
    statement: 'Sign in to TapeMonkey Signal Realm. No transaction or spending approval.',
    issuedAt: new Date(now).toISOString(),
    expirationTime: new Date(now + 300000).toISOString(),
    nonce: randomBytes(20).toString('hex'),
  }).prepareMessage()
  challenges.set(msg, now + 300000)
  return msg
}
export async function verify(message: string, signature: string) {
  const expire = challenges.get(message)
  if (!expire || expire < Date.now() || typeof signature !== 'string' || signature.length > 200)
    throw Error('Login expired')
  challenges.delete(message)
  const parsed = new SiweMessage(message)
  const result = await parsed.verify({ signature, domain: new URL(origin).host, nonce: parsed.nonce })
  if (!result.success || parsed.chainId !== chainId || parsed.uri !== origin)
    throw Error('Invalid wallet signature')
  return parsed.address.toLowerCase()
}
export const sign = (id: string, official: boolean) =>
  new SignJWT({ official, chainId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(id)
    .setAudience(origin)
    .setIssuer('signal-realm')
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(official ? '4h' : '30d')
    .sign(key)
export async function identity(token: string) {
  const { payload } = await jwtVerify(token, key, {
    audience: origin,
    issuer: 'signal-realm',
    algorithms: ['HS256'],
  })
  if (!payload.sub || payload.chainId !== chainId || !payload.exp) throw Error('Expired')
  return { id: payload.sub, official: payload.official === true, expires: payload.exp * 1000 }
}
export const auth = (r: Request) => identity(r.get('Authorization')?.replace(/^Bearer /, '') || '')
