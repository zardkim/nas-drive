import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import type { FileItem } from '../shared/api.ts'
import { date, kind, size, type SortKey } from './format.ts'
import { FileIcon } from './icons.tsx'

export type FilesProps = {
  items: FileItem[]; view: 'list' | 'tile'; rowHeight: number; selected: Set<string>; cursor: number; cut: Set<string>
  sort: SortKey; desc: boolean
  onSort: (k: SortKey) => void
  onPick: (index: number, e: { ctrl: boolean; shift: boolean }) => void
  onOpen: (i: FileItem) => void
  onMenu: (e: MouseEvent, index: number) => void
  onColumns: (n: number) => void
}
const COLS: [SortKey, string][] = [['name', '이름'], ['mtime', '수정한 날짜'], ['kind', '종류'], ['size', '크기']]
const GAP = 8, TILE = 68 + GAP

/** 화면에 보이는 줄만 그린다. 파일이 1만 개여도 느려지지 않는다 */
export function Files(p: FilesProps) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const o = new ResizeObserver(() => setWidth(box.current?.clientWidth ?? 0))
    o.observe(box.current!)
    return () => o.disconnect()
  }, [])
  const tile = p.view === 'tile'
  const columns = tile ? Math.max(1, Math.floor((width - 20 + GAP) / (230 + GAP))) : 1
  const { onColumns } = p
  useEffect(() => onColumns(columns), [columns, onColumns])
  const height = tile ? TILE : p.rowHeight
  const v = useVirtualizer({ count: Math.ceil(p.items.length / columns), getScrollElement: () => box.current, estimateSize: () => height, overscan: 8 })
  useEffect(() => v.measure(), [v, height])
  useEffect(() => {
    if (p.cursor >= 0) v.scrollToIndex(Math.floor(p.cursor / columns), { align: 'auto' })
  }, [v, p.cursor, columns])

  const cell = (i: FileItem, index: number) => ({
    role: 'row', 'aria-selected': p.selected.has(i.path), 'aria-rowindex': index + 1, title: i.name,
    onMouseDown: (e: MouseEvent) => { if (e.button === 0) p.onPick(index, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }) },
    onDoubleClick: () => p.onOpen(i),
    onContextMenu: (e: MouseEvent) => p.onMenu(e, index),
  })
  const cls = (i: FileItem, index: number) => `${p.selected.has(i.path) ? ' sel' : ''}${index === p.cursor ? ' cursor' : ''}${p.cut.has(i.path) ? ' cut' : ''}`
  return (
    <>
      {!tile && (
        <div className="cols head">
          {COLS.map(([k, label]) => <div key={k}><button type="button" onClick={() => p.onSort(k)} aria-label={`${label}순으로 정렬`}>{label}{p.sort === k ? (p.desc ? ' ↓' : ' ↑') : ''}</button></div>)}
        </div>
      )}
      <div ref={box} className="scroll" role="grid" aria-label="파일 목록" aria-multiselectable="true" aria-rowcount={p.items.length}>
        <div className="inner" style={{ height: v.getTotalSize() }}>
          {v.getVirtualItems().flatMap((line) =>
            p.items.slice(line.index * columns, (line.index + 1) * columns).map((i, c) => {
              const index = line.index * columns + c
              if (!tile) {
                return (
                  <div key={i.path} {...cell(i, index)} className={`cols row${cls(i, index)}`} style={{ top: line.start }}>
                    <div className="name" role="gridcell"><FileIcon name={i.name} isDir={i.isDir} /><span className="clip">{i.name}</span></div>
                    <div className="clip" role="gridcell">{date(i.mtime)}</div><div className="clip" role="gridcell">{kind(i)}</div><div role="gridcell">{i.isDir ? '' : size(i.size)}</div>
                  </div>
                )
              }
              const w = 100 / columns
              return (
                <div key={i.path} {...cell(i, index)} className={`tile${cls(i, index)}`} style={{ top: line.start, left: `calc(${c * w}% + ${(c * GAP) / columns}px)`, width: `calc(${w}% - ${(GAP * (columns - 1)) / columns}px)` }}>
                  <FileIcon name={i.name} isDir={i.isDir} size={44} />
                  <div role="gridcell"><div className="clip">{i.name}</div><small className="clip">{i.isDir ? '폴더' : `${kind(i)}, ${size(i.size)}`}</small></div>
                </div>
              )
            }),
          )}
        </div>
      </div>
    </>
  )
}
