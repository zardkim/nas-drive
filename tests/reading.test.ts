import assert from 'node:assert/strict'
import { mkdir, mkdtemp, open, readdir, readlink, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { Jobs } from '../src/main/jobs.ts'
import { parseProbe, plan } from '../src/main/media.ts'
import { Worker } from 'node:worker_threads'
import { Search } from '../src/main/search.ts'
import { SynologyProvider } from '../src/nas/synology.ts'
import { startMock, type MockOptions } from './mock-dsm.ts'

async function start(t: TestContext, o: MockOptions = {}) {
  const m = await startMock({ plain: true, ...o })
  const nas = new SynologyProvider({ protocol: 'http', host: m.host, port: m.port }, { account: m.account, password: m.password })
  t.after(async () => { await nas.close(); await m.stop() })
  await nas.connect()
  return { m, nas }
}
/** 앱처럼 찾기를 다른 스레드에서 한다 */
const finder = (on: boolean) => (on ? () => new Worker(new URL('../src/main/finder.ts', import.meta.url)) : undefined)
const all = async (r: Readable) => { const p: Buffer[] = []; for await (const c of r) p.push(c as Buffer); return Buffer.concat(p).toString() }

for (const quirk of [undefined, 'no-disposition', 'block-get', 'plain-plus', 'cookie-only'] as const) {
  for (const range of [true, false]) {
    test(`파일 읽기: ${quirk ?? '보통'} NAS${range ? '' : ', 일부만 보내지 못함'}`, async (t) => {
      const { m, nas } = await start(t, { quirk, range })
      const files = { 'a b+c %.jpg': '0123456789'.repeat(20_000), '설정.json': '{"success":false}', '오류 모양.json': '{"a":1}', '글.txt': 'x'.repeat(100_000), '빈.txt': '' }
      for (const [n, s] of Object.entries(files)) {
        await writeFile(join(m.root, 'photo', n), s)
        const d = await nas.download(`/photo/${n}`)
        assert.equal(await all(d.body), s, n)
        assert.equal(d.size, s.length)
      }
      const part = await nas.download('/photo/a b+c %.jpg', {}, { start: 100_003, end: 100_007 })
      assert.deepEqual([await all(part.body), part.partial, part.size, part.range], ['34567', true, 5, 'bytes 100003-100007/200000'])
      const tail = await nas.download('/photo/a b+c %.jpg', {}, { start: 199_998 })
      assert.equal(await all(tail.body), '89')
      await assert.rejects(nas.download('/photo/없음.jpg'), /파일이나 폴더가 없습니다/)
      m.expireSessions()
      assert.equal(await all((await nas.download('/photo/글.txt')).body), files['글.txt'])
    })
  }
}

test('되는 방법을 찾으면 다음부터 그것만 쓴다', async (t) => {
  const { m, nas } = await start(t, { quirk: 'block-get' })
  await writeFile(join(m.root, 'photo', 'a.jpg'), 'x')
  await all((await nas.download('/photo/a.jpg')).body)
  const n = m.seen.requests
  await all((await nas.download('/photo/a.jpg')).body)
  assert.equal(m.seen.requests, n + 1)
})

test('끝내 못 읽으면 진짜 이유를 알리고, 미리보기는 따로 된다. 진단에는 이름과 주소가 없다', async (t) => {
  const { m, nas } = await start(t, { quirk: 'no-download' })
  await writeFile(join(m.root, 'photo', '비밀이름.jpg'), 'x')
  await assert.rejects(nas.download('/photo/비밀이름.jpg'), /안내 페이지/)
  assert.ok((await all((await nas.thumbnail('/photo/비밀이름.jpg')).body)).length > 1000)
  const r = (await nas.diagnose()).join('\n')
  assert.match(r, /주소로 요청: 실패 \(HTTP 200, text\/html/)
  assert.match(r, /미리보기: 정상/)
  for (const s of ['비밀이름', m.account, m.host, 'photo']) assert.ok(!r.includes(s), s)
})

test('영상 정보를 읽고 재생 방법을 고른다', () => {
  const out = (box: string, ...streams: string[]) => `Input #0, ${box}, from 'http://x':\n  Duration: 01:02:03.50, start: 0.000000, bitrate: 1 kb/s\n${streams.map((s, i) => `  Stream #0:${i}(und): ${s}`).join('\n')}\nAt least one output file must be specified`
  const mode = (hevc: boolean, ...a: [string, ...string[]]) => plan(parseProbe(out(...a))!, hevc).mode
  const h264 = 'Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1920x1080, 30 fps'
  const hevc = 'Video: hevc (Main 10), yuv420p10le(tv), 3840x2160, 24 fps'
  assert.equal(parseProbe(out('matroska,webm', h264))!.duration, 3723.5)
  assert.equal(mode(false, 'mov,mp4,m4a,3gp,3g2,mj2', h264, 'Audio: aac (LC), 48000 Hz, stereo'), 'direct')
  assert.equal(mode(false, 'matroska,webm', h264, 'Audio: ac3, 48000 Hz, 5.1(side)'), 'copy')
  assert.equal(mode(false, 'mpegts', h264, 'Audio: aac (LC), 48000 Hz'), 'copy')
  assert.equal(mode(false, 'mov,mp4,m4a,3gp,3g2,mj2', hevc, 'Audio: aac (LC)'), 'encode')
  assert.equal(mode(true, 'mov,mp4,m4a,3gp,3g2,mj2', hevc, 'Audio: aac (LC)'), 'direct')
  assert.equal(mode(true, 'matroska,webm', hevc, 'Audio: eac3'), 'copy')
  assert.equal(mode(false, 'matroska,webm', 'Video: h264 (High 10), yuv420p10le, 1280x720', 'Audio: flac'), 'encode')
  assert.equal(mode(false, 'avi', 'Video: mpeg4 (Simple Profile), yuv420p, 640x360', 'Audio: mp3'), 'encode')
  assert.equal(mode(false, 'mp3', 'Audio: mp3, 44100 Hz', 'Video: mjpeg (Baseline), yuvj420p(pc), 500x500 (attached pic)'), 'direct')
  assert.equal(mode(false, 'asf', 'Audio: wmav2, 44100 Hz'), 'encode')
  assert.equal(parseProbe('Connection refused'), undefined)
})

for (const thread of [false, true]) test(`색인: 하위 폴더까지 찾고, 바뀐 것을 따라가고, 다시 켜도 남는다${thread ? ' (찾기 스레드)' : ''}`, async (t) => {
  const { m, nas } = await start(t)
  const dir = await mkdtemp(join(tmpdir(), 'idx-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const at = (...p: string[]) => join(m.root, 'photo', ...p)
  await mkdir(at('2026', '제주'), { recursive: true })
  await mkdir(at('#recycle'))
  for (const p of [['2026', '제주', '가족 사진 1.JPG'], ['2026', '제주', '가족 사진 2.jpg'], ['2026', '사진.txt'], ['2026', '.사진숨김'], ['2026', '제주', '50%_할인.txt'], ['#recycle', '사진 지움.jpg']]) await writeFile(at(...p), '')
  await writeFile(at('2026', '한글분리.txt'.normalize('NFD')), '')
  let s = new Search(dir, () => nas, () => {}, 0, finder(thread))
  t.after(() => s.close())
  const find = async (q: string, hidden = false) => (await s.find(q, ['n'], hidden)).items.map((i) => i.name)
  assert.equal(s.view('n').state, 'none')
  await s.auto('n')
  assert.equal(s.view('n').state, 'ready')
  assert.deepEqual(await find('사진'), ['사진.txt', '가족 사진 1.JPG', '가족 사진 2.jpg'])
  assert.deepEqual(await find('jpg  가족'), ['가족 사진 1.JPG', '가족 사진 2.jpg'])
  assert.deepEqual(await find('사진숨김', true), ['.사진숨김'])
  assert.equal((await find('한글분리')).length, 1)
  assert.deepEqual(await find('%_'), ['50%_할인.txt'])
  assert.deepEqual(await find('50%_할'), ['50%_할인.txt'])
  // 세 글자 이상은 글자 색인으로 찾는다. 대소문자는 가리지 않는다
  assert.deepEqual(await find('jpg'), ['가족 사진 1.JPG', '가족 사진 2.jpg', '사진 지움.jpg'].filter((x) => !x.includes('지움')))
  assert.deepEqual(await find('1.jpg'), ['가족 사진 1.JPG'])
  assert.deepEqual(await find('진2.j'), []) // 글자가 이어져 있어야 한다
  assert.deepEqual(await find("'\""), [])
  assert.deepEqual(await find(' '), [])
  // 앱에서 본 폴더는 바로 반영한다. 없어진 폴더는 그 아래까지 사라진다
  await rename(at('2026', '제주'), at('2026', '부산'))
  await s.seen('n', '/photo/2026', (await nas.list('/photo/2026')).items)
  assert.deepEqual(await find('가족'), [])
  assert.deepEqual(await find('부산'), ['부산'])
  assert.deepEqual(await find('2.jpg'), []) // 바뀐 줄은 글자 색인에서도 빠진다
  const n = m.seen.requests
  await s.auto('n') // 하루가 지나지 않았으면 다시 읽지 않는다
  assert.equal(m.seen.requests, n)
  await s.build('n')
  assert.equal((await find('가족')).length, 2)
  await s.close()
  s = new Search(dir, () => nas, () => {}, 0, finder(thread))
  assert.equal((await find('가족')).length, 2)
  assert.equal(s.view('n').state, 'ready')
  // 연결이 끊겨도 있던 색인은 남는다
  await m.stop().catch(() => {})
  await s.build('n')
  assert.equal(s.view('n').state, 'ready')
  assert.ok(s.view('n').error)
  assert.equal((await find('가족')).length, 2)
  await s.forget('n')
  assert.equal(s.view('n').state, 'none')
})

test('색인: 본 폴더를 기억해 다음에 먼저 보여 주고, 색인을 만들기 전에는 찾기에 쓰지 않는다', async (t) => {
  const { m, nas } = await start(t)
  const dir = await mkdtemp(join(tmpdir(), 'idx-'))
  const s = new Search(dir, () => nas, () => {})
  t.after(async () => { await s.close(); await rm(dir, { recursive: true, force: true }) })
  await mkdir(join(m.root, 'photo', '안쪽'), { recursive: true })
  await writeFile(join(m.root, 'photo', '메모.txt'), '')
  assert.equal(await s.cached('n', '/photo'), undefined)
  await s.seen('n', '/photo', (await nas.list('/photo')).items)
  assert.deepEqual((await s.cached('n', '/photo'))!.map((i) => [i.name, i.isDir]).sort(), [['메모.txt', false], ['안쪽', true]])
  assert.equal(await s.cached('n', '/photo/안쪽'), undefined)
  assert.deepEqual((await s.find('메모', ['n'], false)).items, [])
  // 없어진 폴더는 기억에서도 지운다
  await s.seen('n', '/photo/안쪽', [])
  assert.deepEqual(await s.cached('n', '/photo/안쪽'), [])
  await s.seen('n', '/photo', [])
  assert.equal(await s.cached('n', '/photo/안쪽'), undefined)
})

test('색인: 저절로 만드는 색인은 정한 시간이 지난 뒤 한 NAS씩 만든다', async (t) => {
  const { nas } = await start(t)
  const dir = await mkdtemp(join(tmpdir(), 'idx-'))
  const s = new Search(dir, () => nas, () => {}, 300)
  t.after(async () => { await s.close(); await rm(dir, { recursive: true, force: true }) })
  const at = Date.now()
  let both = 0
  const a = s.auto('a').then(() => { if (s.view('b').state === 'building') both++ })
  const b = s.auto('b')
  await new Promise((ok) => setTimeout(ok, 100))
  assert.notEqual(s.view('a').state, 'building')
  await Promise.all([a, b])
  assert.ok(Date.now() - at >= 300)
  assert.equal(both, 0)
  assert.deepEqual([s.view('a').state, s.view('b').state], ['ready', 'ready'])
})

test('색인: 깨진 파일은 버리고 다시 만들고, 목록에 없는 NAS의 색인은 지운다', async (t) => {
  const { m, nas } = await start(t)
  const dir = await mkdtemp(join(tmpdir(), 'idx-'))
  const opened: Search[] = []
  // 정리는 등록한 순서대로 하므로 한곳에서 닫고 나서 지운다. Windows는 열린 파일을 지우지 못한다
  t.after(async () => { for (const x of opened) await x.close(); await rm(dir, { recursive: true, force: true }) })
  await writeFile(join(m.root, 'photo', '찾을 것.txt'), '')
  await writeFile(join(dir, 'n.db'), '데이터베이스가 아님'.repeat(500))
  await writeFile(join(dir, '지운NAS.db'), '')
  await writeFile(join(dir, '지운NAS.db-wal'), '')
  const s = new Search(dir, () => nas, () => {})
  opened.push(s)
  await s.tidy(['n'])
  assert.ok(!(await readdir(dir)).some((n) => n.startsWith('지운NAS')))
  await s.build('n')
  assert.deepEqual((await s.find('찾을', ['n'], false)).items.map((i) => i.name), ['찾을 것.txt'])
  await s.close()
  // 깨진 파일을 닫지 않으면 Windows에서 지울 수 없다
  if (process.platform === 'linux') assert.ok(!(await Promise.all((await readdir('/proc/self/fd')).map((n) => readlink(`/proc/self/fd/${n}`).catch(() => '')))).some((x) => x.startsWith(dir)))
  // 열리기는 하지만 안쪽이 깨진 경우
  const f = await open(join(dir, 'n.db'), 'r+')
  await f.write(Buffer.alloc((await f.stat()).size - 4096, 0xff), 0, undefined, 4096)
  await f.close()
  const again = new Search(dir, () => nas, () => {})
  opened.push(again)
  for (let i = 0; i < 2; i++) await again.build('n').catch(() => {})
  assert.deepEqual((await again.find('찾을', ['n'], false)).items.map((i) => i.name), ['찾을 것.txt'])
})

test('색인: 예전 형식의 색인은 버리고 새로 만든다', async (t) => {
  const { m, nas } = await start(t)
  const dir = await mkdtemp(join(tmpdir(), 'idx-'))
  const opened: Search[] = []
  t.after(async () => { for (const x of opened) await x.close(); await rm(dir, { recursive: true, force: true }) })
  await writeFile(join(m.root, 'photo', '새 형식.txt'), '')
  const old = new DatabaseSync(join(dir, 'n.db'))
  old.exec("CREATE TABLE items(path TEXT PRIMARY KEY, dir TEXT, name TEXT, key TEXT, isdir INT, size INT, mtime INT, gen INT) WITHOUT ROWID; CREATE TABLE meta(k TEXT PRIMARY KEY, v INT); INSERT INTO meta VALUES('at', 1); INSERT INTO items VALUES('/photo/옛것.txt','/photo','옛것.txt','옛것.txt',0,0,0,1); PRAGMA user_version=1")
  old.close()
  const s = new Search(dir, () => nas, () => {}, 0, finder(true))
  opened.push(s)
  await s.open('n')
  assert.equal(s.view('n').state, 'none') // 다시 만들어야 한다
  await s.build('n')
  assert.deepEqual((await s.find('옛것', ['n'], false)).items, [])
  assert.deepEqual((await s.find('새 형식', ['n'], false)).items.map((i) => i.name), ['새 형식.txt'])
  // 지우기 전에 찾기 스레드가 연 파일도 닫는다
  await s.forget('n')
  assert.ok(!(await readdir(dir)).some((n) => n.startsWith('n.db')))
})

test('전송 목록: 다시 받기, 항목 지우기', async () => {
  const ran: string[] = []
  const idle = async (j: Jobs) => { while (j.active) await new Promise((ok) => setTimeout(ok, 5)) }
  const jobs = new Jobs(() => {})
  const id = jobs.add('download', 'n', 'a', async () => void ran.push('처음'), { again: () => async () => void ran.push('다시'), saved: () => '/비밀/a' })
  await idle(jobs)
  assert.deepEqual([jobs.views()[0]!.again, jobs.views()[0]!.saved, jobs.saved(id)], [true, true, '/비밀/a'])
  assert.ok(!JSON.stringify(jobs.views()).includes('비밀'))
  jobs.retry(id)
  await idle(jobs)
  assert.deepEqual(ran, ['처음', '다시'])
  const up = jobs.add('upload', 'n', 'b', async () => void ran.push('올림'))
  await idle(jobs)
  jobs.retry(up) // 끝난 업로드는 다시 하지 않는다
  assert.equal(ran.length, 3)
  const long = jobs.add('download', 'n', 'c', ({ signal }) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error()))))
  jobs.remove(long) // 진행 중이면 지우지 않는다
  jobs.remove(id)
  assert.deepEqual(jobs.views().map((j) => j.title), ['b', 'c'])
  jobs.cancel(long)
  await idle(jobs)
  jobs.clear()
  assert.deepEqual(jobs.views(), [])
})

test('색인: 이름과 크기, 또는 크기만 같은 파일을 여러 드라이브에 걸쳐 찾는다', async (t) => {
  const { m, nas } = await start(t)
  const dir = await mkdtemp(join(tmpdir(), 'idx-'))
  const s = new Search(dir, () => nas, () => {})
  t.after(async () => { await s.close(); await rm(dir, { recursive: true, force: true }) })
  const at = (...p: string[]) => join(m.root, 'photo', ...p)
  for (const d of ['가', '나', '다']) await mkdir(at(d), { recursive: true })
  await writeFile(at('가', '사진.jpg'), Buffer.alloc(2000))
  await writeFile(at('나', '사진.JPG'), Buffer.alloc(2000))
  await writeFile(at('다', '다른 이름.jpg'), Buffer.alloc(2000))
  await writeFile(at('다', '.숨김.jpg'), Buffer.alloc(2000))
  await writeFile(at('가', '작음.txt'), Buffer.alloc(10))
  await writeFile(at('나', '작음.txt'), Buffer.alloc(10))
  const names = (r: { groups: { items: { name: string; conn: string }[] }[] }) => r.groups.map((g) => g.items.map((i) => `${i.conn}:${i.name}`).sort())
  // 색인이 없는 드라이브는 건너뛴다
  assert.deepEqual((await s.duplicates({ by: 'name', min: 1, ids: ['a'] }, false)).groups, [])
  await s.build('a')
  assert.deepEqual(names(await s.duplicates({ by: 'name', min: 1000, ids: ['a'] }, false)), [['a:사진.JPG', 'a:사진.jpg']])
  assert.deepEqual(names(await s.duplicates({ by: 'name', min: 1, ids: ['a'] }, false)), [['a:사진.JPG', 'a:사진.jpg'], ['a:작음.txt', 'a:작음.txt']])
  assert.deepEqual(names(await s.duplicates({ by: 'size', min: 1000, ids: ['a'] }, false)), [['a:다른 이름.jpg', 'a:사진.JPG', 'a:사진.jpg']])
  assert.deepEqual(names(await s.duplicates({ by: 'size', min: 1000, ids: ['a'] }, true)), [['a:.숨김.jpg', 'a:다른 이름.jpg', 'a:사진.JPG', 'a:사진.jpg']])
  assert.deepEqual((await s.duplicates({ by: 'name', min: 3000, ids: ['a'] }, false)).groups, [])
  await s.build('b')
  const both = await s.duplicates({ by: 'name', min: 1000, ids: ['a', 'b'] }, false)
  // 비울 수 있는 크기가 큰 묶음이 먼저 나온다
  assert.deepEqual(names(both), [['a:사진.JPG', 'a:사진.jpg', 'b:사진.JPG', 'b:사진.jpg'], ['a:다른 이름.jpg', 'b:다른 이름.jpg']])
  assert.deepEqual([both.files, both.wasted, both.more], [6, 8000, false])
  // 앱에서 지운 것은 바로 빠진다
  await s.gone('a', ['/photo/가'])
  assert.deepEqual(names(await s.duplicates({ by: 'name', min: 1000, ids: ['a'] }, false)), [])
})
