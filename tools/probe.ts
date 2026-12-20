// 실제 NAS 확인 도구 (PLAN.md 0단계).
// 지정한 폴더 안에 새 폴더를 하나 만들고 그 안에서만 작업한 뒤 지운다. 다른 파일은 읽거나 바꾸지 않는다.
// 결과 파일에는 주소, 계정, 비밀번호, OTP, 세션, 파일 이름을 적지 않는다.
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { Readable, Writable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { CertificateError, HttpError, inspectCertificate } from '../src/nas/http.ts'
import { SynologyError, SynologyProvider } from '../src/nas/synology.ts'

const DEVICE = 'NAS Drive 확인 도구'
export type ProbeInput = {
  host: string; port: number; fingerprint?: string; account: string; password: string; folder: string
  largeBytes: number
  askOtp: () => Promise<string>
  log: (line: string) => void
}
type Status = 'ok' | 'fail' | 'skip' | 'info'
export type ProbeResult = { at: string; checks: { name: string; status: Status; detail: string }[]; apis: Record<string, string> }

/** 압축되지 않고 처음부터 다시 만들 수 있는 시험 데이터 */
function testData(size: number): Readable {
  const cipher = createCipheriv('aes-128-ctr', Buffer.alloc(16, 7), Buffer.alloc(16))
  const zero = Buffer.alloc(1 << 18)
  return Readable.from((function* () {
    for (let left = size; left > 0; left -= zero.length) yield cipher.update(left < zero.length ? zero.subarray(0, left) : zero)
  })())
}
async function digest(s: Readable): Promise<string> {
  const h = createHash('sha256')
  for await (const c of s) h.update(c as Buffer)
  return h.digest('hex')
}
/** 예상하지 못한 오류 문장에는 주소가 들어갈 수 있어 종류만 남긴다 */
function reason(e: unknown): string {
  if (e instanceof SynologyError) return `${e.message} [${e.api}${e.details.length ? `, 세부 ${e.details.join(', ')}` : ''}]`
  if (e instanceof HttpError || e instanceof CertificateError) return e.message
  const x = e as { code?: unknown; message?: string }
  if (typeof x?.code === 'string') return x.code
  return /[가-힣]/.test(x?.message ?? '') ? x.message! : '알 수 없는 오류'
}
const mb = (n: number) => `${Math.round(n / 1048576).toLocaleString('ko-KR')}MB`

export async function runProbe(i: ProbeInput): Promise<ProbeResult> {
  const result: ProbeResult = { at: new Date().toISOString(), checks: [], apis: {} }
  const note = (name: string, status: Status, detail = '') => {
    result.checks.push({ name, status, detail })
    i.log(`${{ ok: '[정상]', fail: '[실패]', skip: '[생략]', info: '[정보]' }[status]} ${name}${detail ? `: ${detail}` : ''}`)
  }
  const check = async (name: string, run: () => Promise<string | void>): Promise<boolean> => {
    try {
      note(name, 'ok', (await run()) ?? '')
      return true
    } catch (e) {
      note(name, 'fail', reason(e))
      return false
    }
  }
  const target = { host: i.host, port: i.port, fingerprint: i.fingerprint }
  const cred = { account: i.account, password: i.password, deviceName: DEVICE }

  await check('다른 인증서 차단', async () => {
    const p = new SynologyProvider({ ...target, fingerprint: '00' }, { account: 'x', password: 'x' })
    try {
      await p.connect()
    } catch (e) {
      if (e instanceof CertificateError) return '요청을 보내기 전에 끊음'
      throw e
    } finally {
      await p.close()
    }
    throw new Error('다른 인증서인데 연결됐습니다')
  })

  let nas = new SynologyProvider(target, cred)
  const recordApis = () => {
    for (const [k, v] of Object.entries(nas.apis)) result.apis[k] = `${v.path} ${v.minVersion}-${v.maxVersion}`
  }
  let usedOtp = false
  const signedIn = await check('로그인', async () => {
    try {
      await nas.connect()
    } catch (e) {
      recordApis()
      if (!(e instanceof SynologyError && e.api === 'SYNO.API.Auth' && e.code === 403)) throw e
      await nas.close()
      nas = new SynologyProvider(target, { ...cred, otp: await i.askOtp() })
      usedOtp = true
      await nas.connect()
    }
    recordApis()
    return usedOtp ? 'OTP 사용' : 'OTP 없이'
  })
  if (!signedIn) {
    await nas.close()
    return result
  }

  if (!usedOtp) note('이 기기 기억 (OTP 생략)', 'skip', '이 계정은 OTP를 쓰지 않습니다')
  else {
    await check('이 기기 기억 (OTP 생략)', async () => {
      if (!nas.deviceId) throw new Error('DSM이 기기 값을 주지 않았습니다')
      const again = new SynologyProvider(target, { ...cred, deviceId: nas.deviceId })
      try {
        await again.connect()
      } finally {
        await again.close()
      }
      return 'OTP 없이 다시 로그인됨'
    })
  }

  const dir = `${i.folder}/nas-drive-probe-${randomBytes(4).toString('hex')}`
  let made = false
  try {
    await check('공유 폴더 목록', async () => `${(await nas.list('/')).total}개`)
    made = await check('새 폴더', () => nas.mkdir(i.folder, dir.slice(i.folder.length + 1)))
    if (!made) return result

    const small = await buffer(testData(1_000_003))
    const name = '한글 & "따옴표" + 100%.bin'
    const mtime = Date.UTC(2026, 0, 2, 3, 4, 5)
    const put = (n: string, conflict: 'error' | 'skip' | 'overwrite', data = small) =>
      nas.upload(dir, n, { size: data.length, mtime, open: () => Readable.from([data]) }, conflict)

    await check('한글·특수문자 이름으로 업로드', async () => {
      await put(name.normalize('NFD'), 'error')
      const f = (await nas.list(dir)).items[0]
      if (!f) throw new Error('올린 파일이 목록에 없습니다')
      if (f.name !== name) throw new Error('이름이 다르게 저장됐습니다')
      if (f.size !== small.length) throw new Error('크기가 다릅니다')
      return f.mtime === mtime ? '이름, 크기, 수정 시각 일치' : '이름과 크기 일치, 수정 시각은 다름'
    })
    await put('a.bin', 'error').catch(() => {})
    await check('같은 이름 처리', async () => {
      let refused = ''
      await put('a.bin', 'error', Buffer.from('1')).catch((e) => (refused = reason(e)))
      if (!refused) throw new Error('묻지 않고 덮어썼습니다')
      await put('a.bin', 'skip', Buffer.from('1'))
      if ((await nas.stat(`${dir}/a.bin`)).size !== small.length) throw new Error('건너뛰기가 덮어썼습니다')
      await put('a.bin', 'overwrite')
      return refused
    })
    await check('이름 변경, 복사, 이동', async () => {
      await nas.rename(`${dir}/a.bin`, '나.bin')
      await nas.mkdir(dir, 'sub')
      await nas.copyMove([`${dir}/나.bin`], `${dir}/sub`, false, 'error')
      await nas.stat(`${dir}/나.bin`)
      await nas.copyMove([`${dir}/나.bin`], `${dir}/sub`, true, 'overwrite')
      if ((await nas.list(`${dir}/sub`)).total !== 1) throw new Error('복사한 파일이 없습니다')
      const gone = await nas.stat(`${dir}/나.bin`).then(() => false, (e) => e instanceof SynologyError && e.code === 408)
      if (!gone) throw new Error('이동 후 원본 상태가 예상과 다릅니다')
    })
    await check('같은 이름 복사 거부', async () => {
      await put('나.bin', 'error')
      let refused = ''
      await nas.copyMove([`${dir}/나.bin`], `${dir}/sub`, false, 'error').catch((e) => (refused = reason(e)))
      if (!refused) throw new Error('오류 없이 끝났습니다')
      return refused
    })
    const file = `${dir}/sub/나.bin`
    await check('다운로드', async () => {
      const d = await nas.download(file)
      if (!(await buffer(d.body)).equals(small)) throw new Error('내용이 다릅니다')
      return d.size === undefined ? '내용 일치, 크기는 알려 주지 않음' : '내용 일치, 크기 알려 줌'
    })
    await check('이어받기 (Range)', async () => {
      const d = await nas.download(file, {}, { start: 500_000 })
      if (!d.partial) {
        d.body.destroy()
        throw new Error('NAS가 Range를 무시했습니다')
      }
      if (!(await buffer(d.body)).equals(small.subarray(500_000))) throw new Error('이어받은 내용이 다릅니다')
      return '중간부터 받은 내용 일치'
    })

    if (!i.largeBytes) note('대용량 전송', 'skip')
    else {
      const size = i.largeBytes
      const want = await digest(testData(size))
      const measure = async (label: string, run: (tick: (n: number) => void) => Promise<void>) => {
        const base = process.memoryUsage().rss
        let top = base, shown = 0
        const timer = setInterval(() => (top = Math.max(top, process.memoryUsage().rss)), 100)
        const t0 = performance.now()
        try {
          await run((n) => {
            const pct = Math.floor((n / size) * 10) * 10
            if (pct > shown) i.log(`  ${label} ${(shown = pct)}%`)
          })
        } finally {
          clearInterval(timer)
        }
        const grown = top - base
        if (grown > 300 * 1048576) throw new Error(`메모리가 ${mb(grown)} 늘었습니다`)
        return `${mb(size)}, 초당 ${mb(size / ((performance.now() - t0) / 1000))}, 메모리 증가 ${mb(grown)}`
      }
      const sent = await check('대용량 업로드', () => measure('업로드', async (tick) => {
        await nas.upload(dir, 'large.bin', { size, open: () => testData(size) }, 'error', { onProgress: tick })
        if ((await nas.stat(`${dir}/large.bin`)).size !== size) throw new Error('크기가 다릅니다')
      }))
      if (sent) {
        await check('대용량 다운로드', () => measure('다운로드', async (tick) => {
          const h = createHash('sha256')
          let n = 0
          const { body } = await nas.download(`${dir}/large.bin`)
          for await (const c of body) {
            h.update(c as Buffer)
            tick((n += (c as Buffer).length))
          }
          if (n !== size || h.digest('hex') !== want) throw new Error('내용이 다릅니다')
        }))
      }
    }
  } finally {
    if (made) await check('시험 폴더 삭제', () => nas.remove([dir]))
    await nas.close()
  }
  return result
}

async function askHidden(question: string): Promise<string> {
  const out = new Writable({ write: (_c, _e, cb) => cb() })
  process.stdout.write(question)
  const rl = createInterface({ input: process.stdin, output: out, terminal: true })
  try {
    return await rl.question('')
  } finally {
    rl.close()
    process.stdout.write('\n')
  }
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY) throw new Error('터미널에서 직접 실행하세요. 비밀번호를 화면에 보이지 않게 입력받습니다')
  const ask = async (q: string, fallback = '') => {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    try {
      return (await rl.question(q)).trim() || fallback
    } finally {
      rl.close()
    }
  }
  const host = (await ask('NAS 주소 (예: 192.168.0.10): ')).replace(/^https:\/\//, '').replace(/\/.*$/, '')
  const port = Number(await ask('HTTPS 포트 [5001]: ', '5001'))
  if (!host || host.includes(':') || !Number.isInteger(port)) throw new Error('주소와 포트를 따로 입력하세요')
  const cert = await inspectCertificate({ host, port })
  let fingerprint: string | undefined
  if (!cert.trusted) {
    console.log(`\n공인 인증서가 아닙니다.\n  이름: ${cert.subject}\n  만료: ${cert.validTo}\n  SHA-256: ${cert.fingerprint}`)
    if ((await ask('내 NAS의 인증서가 맞으면 y를 입력하세요: ')) !== 'y') throw new Error('중단했습니다')
    fingerprint = cert.fingerprint
  }
  const account = await ask('계정: ')
  const password = await askHidden('비밀번호 (보이지 않음): ')
  const folder = `/${(await ask('시험할 폴더 (예: /test): ')).replace(/^\/+|\/+$/g, '')}`
  if (folder === '/') throw new Error('시험할 폴더를 입력하세요')
  const gb = Number(await ask('대용량 시험 크기 GB, 0이면 생략 [5]: ', '5'))
  if (!(gb >= 0 && gb <= 50)) throw new Error('0에서 50 사이로 입력하세요')
  console.log(`\n${folder} 안에 새 폴더를 만들어 시험하고 지웁니다.\n`)
  const r = await runProbe({ host, port, fingerprint, account, password, folder, largeBytes: Math.round(gb * 1024 ** 3), askOtp: () => ask('OTP 6자리: '), log: console.log })
  const out = new URL('../probe-result.json', import.meta.url)
  await writeFile(out, JSON.stringify(r, null, 2))
  const failed = r.checks.filter((c) => c.status === 'fail').length
  console.log(`\n실패 ${failed}건. 결과: ${out.pathname}`)
  process.exitCode = failed ? 1 : 0
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(`중단: ${e instanceof Error ? e.message : e}`)
    process.exitCode = 1
  })
}
