// NAS 목록을 파일로 내보내고 가져온다. 비밀번호는 사용자가 정한 암호로 잠근 파일에만 넣는다.
import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCb } from 'node:crypto'
import { promisify } from 'node:util'
import { parseAddress, addressText } from '../shared/address.ts'
import { NAS_COLORS } from '../shared/themes.ts'
import type { Saved } from './store.ts'

const scrypt = promisify<Buffer, Buffer, number, { N: number; r: number; p: number; maxmem: number }, Buffer>(
  (pw, salt, n, o, cb) => scryptCb(pw, salt, n, o, cb))
const COST = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 2 ** 20 }
const APP = 'nas-drive'
export type Portable = Omit<Saved, 'id' | 'secret'> & { password?: string }
type Locked = { salt: string; iv: string; tag: string; data: string }
type File = { app: string; format: number; connections?: unknown; locked?: Locked }

const key = (passphrase: string, salt: Buffer) => scrypt(Buffer.from(passphrase.normalize('NFC')), salt, 32, COST)

export async function pack(list: Portable[], passphrase?: string): Promise<string> {
  if (passphrase === undefined) {
    // 잠그지 않은 파일은 누구나 고칠 수 있어 승인한 인증서도 빼고, 가져온 뒤 다시 확인받는다
    const connections = list.map(({ password: _p, fingerprint: _f, ...c }) => c)
    return JSON.stringify({ app: APP, format: 1, connections }, null, 2)
  }
  const [salt, iv] = [randomBytes(16), randomBytes(12)]
  const c = createCipheriv('aes-256-gcm', await key(passphrase, salt), iv)
  const data = Buffer.concat([c.update(JSON.stringify(list), 'utf8'), c.final()])
  const b = (x: Buffer) => x.toString('base64')
  return JSON.stringify({ app: APP, format: 1, locked: { salt: b(salt), iv: b(iv), tag: b(c.getAuthTag()), data: b(data) } }, null, 2)
}

export function read(text: string): { locked: boolean; open: (passphrase?: string) => Promise<Portable[]> } {
  let f: File
  try {
    f = JSON.parse(text) as File
  } catch {
    throw new Error('NAS Drive에서 내보낸 파일이 아닙니다')
  }
  if (f?.app !== APP) throw new Error('NAS Drive에서 내보낸 파일이 아닙니다')
  if (f.format !== 1) throw new Error('더 새로운 버전에서 내보낸 파일입니다. 앱을 업데이트하세요')
  const l = f.locked
  if (!l) return { locked: false, open: async () => check(f.connections).map(({ password: _p, fingerprint: _f, ...c }) => c) }
  return {
    locked: true,
    async open(passphrase = '') {
      let plain: string
      try {
        const b = (x: string) => Buffer.from(x, 'base64')
        const d = createDecipheriv('aes-256-gcm', await key(passphrase, b(l.salt)), b(l.iv), { authTagLength: 16 })
        d.setAuthTag(b(l.tag))
        plain = Buffer.concat([d.update(b(l.data)), d.final()]).toString('utf8')
      } catch {
        throw new Error('암호가 맞지 않거나 파일이 손상됐습니다')
      }
      return check(JSON.parse(plain))
    },
  }
}

/** 파일의 값은 그대로 믿지 않고 하나씩 확인해 새로 만든다 */
function check(list: unknown): Portable[] {
  if (!Array.isArray(list) || list.length > 200) throw new Error('파일의 내용이 올바르지 않습니다')
  return list.map((x: Record<string, unknown>): Portable => {
    const str = (k: string) => (typeof x?.[k] === 'string' && (x[k] as string).length <= 1024 ? (x[k] as string) : '')
    const protocol = x?.protocol === 'http' || x?.protocol === 'quickconnect' ? x.protocol : 'https'
    const host = str('host')
    const account = str('account')
    if (!host || !account || !Number.isInteger(x.port)) throw new Error('파일의 내용이 올바르지 않습니다')
    const at = parseAddress(protocol, protocol === 'quickconnect' ? host : `${host.includes(':') ? `[${host}]` : host}:${x.port as number}`)
    const save = x.save !== false
    const useOtp = x.useOtp === true
    return {
      name: str('name') || addressText({ protocol, ...at }), protocol, ...at, account, save, useOtp, remember: save && useOtp && x.remember === true,
      ...(Number.isInteger(x.color) && NAS_COLORS[x.color as number] ? { color: x.color as number } : {}),
      ...(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(str('fingerprint')) ? { fingerprint: str('fingerprint') } : {}),
      ...(str('password') ? { password: str('password') } : {}),
    }
  })
}
