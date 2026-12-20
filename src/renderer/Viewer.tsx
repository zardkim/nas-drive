import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { FileItem } from '../shared/api.ts'
import { canOpenOutside, fileUrl, openKind } from '../shared/open.ts'
import { size } from './format.ts'
import { FileIcon, Icon } from './icons.tsx'

const TEXT_LIMIT = 2 * 1024 * 1024
export type Viewing = { conn: string; item: FileItem; list: FileItem[] }

/** 파일을 앱 안에서 보여 준다. 이전과 다음은 같은 폴더의 같은 종류 안에서 움직인다 */
export function Viewer({ conn, item, list, onMove, onClose, onDownload, onOutside }: Viewing & { onOutside: (i: FileItem) => void; onMove: (i: FileItem) => void; onClose: () => void; onDownload: (i: FileItem) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => setFailed(''), [item.path])
  const at = list.findIndex((i) => i.path === item.path)
  const move = (n: number) => list[at + n] && onMove(list[at + n]!)
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation()
    // 재생 위치와 글자 선택에 쓰는 화살표는 건드리지 않는다
    if ((e.target as HTMLElement).closest('video,audio,pre')) return
    if (e.key === 'ArrowLeft') move(-1)
    if (e.key === 'ArrowRight') move(1)
  }
  const kind = openKind(item.name)
  const url = fileUrl(conn, item.path, item.mtime)
  const cannot = () => setFailed('이 앱에서 보여 줄 수 없는 형식이거나 NAS에서 읽지 못했습니다')
  let body: ReactNode
  if (failed) {
    body = (
      <div className="empty"><FileIcon name={item.name} isDir={false} size={72} /><p>{failed}</p>
        <div className="actions">
          {canOpenOutside(item.name) && <button type="button" className="primary" onClick={() => onOutside(item)}>기본 앱으로 열기</button>}
          <button type="button" onClick={() => onDownload(item)}>다운로드</button>
        </div>
      </div>
    )
  } else if (kind === 'image') body = <Picture key={url} url={url} name={item.name} onError={cannot} />
  else if (kind === 'video') body = <video key={url} src={url} controls autoPlay onError={cannot} />
  else if (kind === 'audio') body = <div className="empty"><FileIcon name={item.name} isDir={false} size={110} /><audio key={url} src={url} controls autoPlay onError={cannot} /></div>
  else if (kind === 'pdf') body = <iframe key={url} src={url} title={item.name} />
  else body = <TextFile key={url} url={url} total={item.size} onError={setFailed} />
  return (
    <dialog ref={ref} className="viewer" aria-label={item.name} onKeyDown={onKey} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <header>
        <FileIcon name={item.name} isDir={false} /><b className="clip">{item.name}</b><span className="sub">{size(item.size)}</span><span className="gap" />
        {list.length > 1 && <><button type="button" className="plain square" aria-label="이전 파일" title="이전 파일" disabled={at <= 0} onClick={() => move(-1)}><Icon name="back" /></button><span className="sub">{at + 1} / {list.length}</span><button type="button" className="plain square" aria-label="다음 파일" title="다음 파일" disabled={at >= list.length - 1} onClick={() => move(1)}><Icon name="forward" /></button></>}
        <button type="button" className="plain" onClick={() => onDownload(item)}><Icon name="download" size={17} />다운로드</button>
        <button type="button" className="plain square" aria-label="닫기" title="닫기" onClick={onClose} autoFocus><Icon name="close" /></button>
      </header>
      <div className="stage">{body}</div>
    </dialog>
  )
}

function Picture({ url, name, onError }: { url: string; name: string; onError: () => void }) {
  const [full, setFull] = useState(false)
  return <div className={`picture${full ? ' full' : ''}`} title={full ? '누르면 화면에 맞춥니다' : '누르면 원래 크기로 봅니다'} onClick={() => setFull(!full)}><img src={url} alt={name} onError={onError} /></div>
}

/** 오래된 한글 텍스트는 UTF-8이 아닌 경우가 많다 */
export function decodeText(b: Uint8Array, cut: boolean): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  try {
    // 잘린 파일은 마지막 글자가 깨질 수 있어 오류로 보지 않는다
    return new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: cut })
  } catch {
    return new TextDecoder('euc-kr').decode(b)
  }
}
function TextFile({ url, total, onError }: { url: string; total: number; onError: (m: string) => void }) {
  const [text, setText] = useState<string>()
  const cut = total > TEXT_LIMIT
  useEffect(() => {
    if (!total) return setText('')
    const stop = new AbortController()
    fetch(url, { signal: stop.signal, headers: cut ? { Range: `bytes=0-${TEXT_LIMIT - 1}` } : {} })
      .then(async (r) => {
        if (!r.ok) throw new Error(await r.text())
        // 일부만 달라는 요청을 NAS가 무시해도 앞부분만 읽는다
        const parts: Uint8Array[] = []
        let n = 0
        for (const reader = r.body!.getReader(); n < TEXT_LIMIT;) {
          const { done, value } = await reader.read()
          if (done) break
          parts.push(value)
          n += value.length
        }
        stop.signal.throwIfAborted()
        setText(decodeText(new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer()).subarray(0, TEXT_LIMIT), cut))
        stop.abort()
      })
      .catch((e: Error) => { if (!stop.signal.aborted) onError(e.message || '파일을 읽지 못했습니다') })
    return () => stop.abort()
  }, [url, total, cut, onError])
  return <>{cut && <p className="cutnote">파일이 커서 앞부분 2MB만 보여 줍니다</p>}<pre tabIndex={0}>{text === undefined ? '불러오는 중입니다' : text || '빈 파일입니다'}</pre></>
}
