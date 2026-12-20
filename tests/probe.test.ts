import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { inspectCertificate } from '../src/nas/http.ts'
import { runProbe } from '../tools/probe.ts'
import { startMock, type MockOptions } from './mock-dsm.ts'

async function run(o: MockOptions, password?: string) {
  const mock = await startMock(o)
  try {
    const { fingerprint } = await inspectCertificate(mock)
    const r = await runProbe({ host: mock.host, port: mock.port, fingerprint, account: mock.account, password: password ?? mock.password, folder: '/test', largeBytes: 8 * 1048576, askOtp: async () => o.otp ?? '', log: () => {} })
    return { r, left: await readdir(join(mock.root, 'test')), mock, failed: r.checks.filter((c) => c.status === 'fail').map((c) => c.name) }
  } finally {
    await mock.stop()
  }
}

test('모든 항목을 통과하고 흔적과 개인 정보를 남기지 않는다', async () => {
  const { r, left, failed, mock } = await run({ otp: '123456' })
  assert.deepEqual(failed, [], JSON.stringify(r.checks, null, 1))
  assert.deepEqual(left, [])
  assert.equal(r.checks.length, 14)
  const text = JSON.stringify(r)
  for (const secret of [mock.password, mock.account, mock.host, '123456', '_sid']) assert.ok(!text.includes(secret), secret)
})

test('Range를 무시하는 NAS는 그 항목만 실패로 적는다', async () => {
  const { failed, left } = await run({ range: false })
  assert.deepEqual(failed, ['이어받기 (Range)'])
  assert.deepEqual(left, [])
})

test('로그인에 실패하면 거기서 멈춘다', async () => {
  const { failed } = await run({}, 'wrong')
  assert.deepEqual(failed, ['로그인'])
})
