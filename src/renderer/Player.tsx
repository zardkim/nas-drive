import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { FileItem, MediaPlan } from '../shared/api.ts'
import { FileIcon, Icon } from './icons.tsx'
import { t } from '../shared/i18n.ts'

/** 이 컴퓨터가 HEVC를 풀 수 있으면 화질을 건드리지 않고 그대로 보낸다 */
const HEVC = ['hvc1.1.6.L120.B0', 'hvc1.2.4.L120.B0'].every((c) => MediaSource.isTypeSupported(`video/mp4; codecs="${c}"`))
export function clock(s: number): string {
  const n = Math.max(0, Math.floor(s))
  const [h, m, x] = [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(x).padStart(2, '0')}`
}

/** 받으면서 바로 재생한다. 그대로 안 되면 NAS Drive가 바꿔 가며 재생한다 */
export function Player({ conn, item, url, sound, onError }: { conn: string; item: FileItem; url: string; sound: boolean; onError: () => void }) {
  const [plan, setPlan] = useState<MediaPlan>()
  useEffect(() => {
    let on = true
    window.nas.media(conn, item.path, HEVC).then((p) => on && setPlan(p), () => on && onError())
    return () => void (on = false)
  }, [conn, item.path, onError])
  if (!plan) return <div className="player"><p className="wait" role="status">{t('불러오는 중입니다')}</p></div>
  const encode = () => setPlan({ ...plan, mode: 'encode' })
  if (plan.mode !== 'direct') return <Stream key={plan.mode} plan={plan} name={item.name} url={url} sound={sound} onError={plan.mode === 'copy' ? encode : onError} />
  if (sound) return <div className="empty"><FileIcon name={item.name} isDir={false} size={110} /><audio src={url} controls autoPlay onError={encode} /></div>
  // 소리만 나오고 화면이 검은 경우도 바꿔서 재생한다
  return <video src={url} controls autoPlay onError={encode} onLoadedData={(e) => { if (plan.video && !e.currentTarget.videoWidth) encode() }} />
}

/** 바꿔 가며 보내는 영상은 전체 길이를 브라우저가 몰라서 조작 막대를 직접 그린다 */
function Stream({ plan, name, url, sound, onError }: { plan: MediaPlan; name: string; url: string; sound: boolean; onError: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLVideoElement>(null)
  const [base, setBase] = useState(0)
  const [now, setNow] = useState(0)
  const [drag, setDrag] = useState<number>()
  const [playing, setPlaying] = useState(false)
  const [waiting, setWaiting] = useState(true)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const at = drag ?? Math.min(base + now, plan.duration || Infinity)
  const seek = (to: number) => {
    const t = Math.max(0, Math.min(to, Math.max(0, plan.duration - 1)))
    setDrag(undefined)
    setNow(0)
    setWaiting(true)
    setBase(t)
  }
  const toggle = () => {
    const v = ref.current!
    if (v.ended) return seek(0)
    if (v.paused) void v.play().catch(() => {})
    else v.pause()
  }
  useEffect(() => { if (ref.current) Object.assign(ref.current, { volume, muted }) }, [volume, muted, base])
  const full = () => void (document.fullscreenElement ? document.exitFullscreen() : box.current!.requestFullscreen()).catch(() => {})
  const onKey = (e: KeyboardEvent) => {
    const run = { ' ': toggle, ArrowLeft: () => seek(at - 10), ArrowRight: () => seek(at + 10), f: full }[e.key]
    if (!run || (e.target as HTMLElement).closest('.vol') || (e.key === ' ' && (e.target as HTMLElement).closest('button'))) return
    e.preventDefault()
    run()
  }
  const src = `${url}&play=${plan.mode}&at=${base.toFixed(2)}${plan.mode === 'copy' && plan.video === 'hevc' ? '&hevc=1' : ''}`
  return (
    <div ref={box} className="player" onKeyDown={onKey}>
      <div className="screen" onClick={toggle} onDoubleClick={full}>
        {sound && <FileIcon name={name} isDir={false} size={110} />}
        <video key={src} ref={ref} className={sound ? 'none' : ''} src={src} autoPlay onError={onError} onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onPlaying={() => setWaiting(false)} onWaiting={() => setWaiting(true)} />
        {waiting && <p className="wait" role="status">{base ? t('이동하는 중입니다') : t('재생을 준비하는 중입니다')}</p>}
      </div>
      <div className="controls">
        <button type="button" className="plain square" aria-label={playing ? t('일시 정지') : t('재생')} data-tip={playing ? t('일시 정지') : t('재생')} onClick={toggle}><Icon name={playing ? 'pause' : 'play'} /></button>
        <span className="time">{clock(at)}{plan.duration ? ` / ${clock(plan.duration)}` : ''}</span>
        {plan.duration > 0 ? (
          <input type="range" aria-label={t('재생 위치')} aria-valuetext={clock(at)} min={0} max={Math.floor(plan.duration)} value={Math.floor(at)} onKeyDown={(e) => { if (/^Arrow/.test(e.key)) e.preventDefault() }}
            onChange={(e) => setDrag(Number(e.target.value))} onKeyUp={() => { if (drag !== undefined) seek(drag) }} onPointerUp={(e) => seek(Number(e.currentTarget.value))} />
        ) : <span className="gap" />}
        <button type="button" className="plain square" aria-label={muted ? t('소리 켜기') : t('소리 끄기')} data-tip={muted ? t('소리 켜기') : t('소리 끄기')} onClick={() => setMuted(!muted)}><Icon name={muted ? 'mute' : 'volume'} /></button>
        <input type="range" className="vol" aria-label={t('음량')} min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(e) => { setVolume(Number(e.target.value)); setMuted(false) }} />
        {!sound && <button type="button" className="plain square" aria-label={t('전체 화면')} data-tip={t('전체 화면')} onClick={full}><Icon name="full" /></button>}
      </div>
    </div>
  )
}
