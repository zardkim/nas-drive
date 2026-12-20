import { useState } from 'react'
import type { ConnectionView, JobView } from '../shared/api.ts'
import { size } from './format.ts'
import { Icon, type IconName } from './icons.tsx'
import { t } from '../shared/i18n.ts'

const KIND: Record<JobView['kind'], [string, IconName]> = { upload: ['업로드', 'upload'], download: ['다운로드', 'download'], copy: ['복사', 'copy'], move: ['이동', 'forward'], delete: ['삭제', 'remove'] }
const FILTERS = { all: '전체', active: '진행 중', done: '완료', failed: '실패' }
type Filter = keyof typeof FILTERS
const group = (j: JobView): Filter => (j.status === 'running' || j.status === 'queued' ? 'active' : j.status === 'done' ? 'done' : 'failed')
export const percent = (j: JobView): number => (j.total > 0 ? Math.min(100, Math.floor((j.done / j.total) * 100)) : 0)

function detail(j: JobView): string {
  const bytes = j.kind === 'upload' || j.kind === 'download' || j.kind === 'move'
  if (j.status === 'queued') return t('차례를 기다리는 중')
  if (j.status === 'canceled') return t('취소됨')
  if (j.status === 'done') return t('{0} 완료{1}', t(KIND[j.kind][0]), bytes && j.total ? `, ${size(j.total)}` : '')
  if (j.status === 'error') return t('{0} 실패', t(KIND[j.kind][0]))
  if (!j.total) return t('{0} 준비 중', t(KIND[j.kind][0]))
  return `${percent(j)}%${bytes ? `, ${size(j.done)} / ${size(j.total)}${j.speed ? t(', 초당 {0}', size(j.speed)) : ''}` : ''}`
}

export function Transfers({ jobs, connections, attempt, onClose }: { jobs: JobView[]; connections: ConnectionView[]; attempt: (run: () => Promise<unknown>) => void; onClose: () => void }) {
  const [filter, setFilter] = useState<Filter>('all')
  const count = (f: Filter) => (f === 'all' ? jobs.length : jobs.filter((j) => group(j) === f).length)
  const shown = jobs.filter((j) => filter === 'all' || group(j) === filter).reverse()
  const act = (label: string, icon: IconName, j: JobView, run: (id: number) => Promise<void>) => (
    <button key={label} type="button" className="plain square" aria-label={`${j.title} ${label}`} data-tip={label} onClick={() => attempt(() => run(j.id))}><Icon name={icon} size={16} /></button>
  )
  return (
    <section className="transfers" aria-label={t('전송 목록')}>
      <header>
        <h2>{t('전송 목록')}</h2>
        <button type="button" className="plain square" aria-label={t('전송 목록 닫기')} data-tip={t('닫기')} onClick={onClose}><Icon name="close" size={16} /></button>
      </header>
      <div className="bar">
        <div className="seg" role="group" aria-label={t('보일 항목')}>{(Object.keys(FILTERS) as Filter[]).map((f) => <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{t(FILTERS[f])}{count(f) ? ` ${count(f)}` : ''}</button>)}</div>
      </div>
      <ul>
        {!shown.length && <li className="none">{jobs.length ? t('해당하는 항목이 없습니다') : t('전송한 항목이 없습니다')}</li>}
        {shown.map((j) => {
          const g = group(j)
          return (
            <li key={j.id} className={g}>
              <span className="badge"><Icon name={g === 'done' ? 'check' : j.status === 'error' ? 'warn' : KIND[j.kind][1]} size={17} /></span>
              <div className="what">
                <div className="clip" data-tip={j.title}>{j.title}</div>
                {g === 'active' && <progress aria-label={t('{0} 진행률', j.title)} value={j.status === 'running' && !j.total ? undefined : j.done} max={j.total || 1} />}
                <small>{detail(j)}<span> · {connections.find((c) => c.id === j.connection)?.name}</span></small>
                {j.error && <small className="why">{j.error}</small>}
              </div>
              <div className="do">
                {g === 'active' && act(t('취소'), 'close', j, window.nas.cancelJob)}
                {j.saved && act(t('폴더에서 보기'), 'folder', j, window.nas.revealJob)}
                {j.again && act(t('다시 다운로드'), 'refresh', j, window.nas.retryJob)}
                {g === 'failed' && act(t('다시 시도'), 'refresh', j, window.nas.retryJob)}
                {g !== 'active' && act(t('목록에서 지우기'), 'remove', j, window.nas.removeJob)}
              </div>
            </li>
          )
        })}
      </ul>
      <footer>
        <button type="button" disabled={!count('active')} onClick={() => attempt(() => Promise.all(jobs.filter((j) => group(j) === 'active').map((j) => window.nas.cancelJob(j.id))))}><Icon name="close" size={14} />{t('모두 취소')}</button>
        <button type="button" disabled={count('active') === jobs.length} onClick={() => attempt(() => window.nas.clearJobs())}><Icon name="remove" size={14} />{t('끝난 항목 지우기')}</button>
      </footer>
    </section>
  )
}
