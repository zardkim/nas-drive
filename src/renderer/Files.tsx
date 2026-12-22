import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import type { FileItem, Settings } from '../shared/api.ts'
import { date, kind, shownName, size, type SortKey } from './format.ts'
import { FileIcon } from './icons.tsx'
import { t } from '../shared/i18n.ts'
import type { DropProps } from './ui.tsx'

export type FilesProps = {
  items: FileItem[]; view: 'list' | 'tile'; rowHeight: number; selected: Set<string>; cursor: number; cut: Set<string>
  settings: Settings
  onSort: (k: SortKey) => void
  onPick: (index: number, e: { ctrl: boolean; shift: boolean }) => void
  onOpen: (i: FileItem, newTab: boolean) => void
  onMenu: (e: MouseEvent, index: number) => void
  onColumns: (n: number) => void
  /** 끌기 시작. 끌 항목의 경로를 돌려준다 */
  onDrag: (index: number, e: DragEvent) => void
  onDragEnd: () => void
  /** 폴더 줄에 놓기. 놓을 수 있는 폴더 위에 있으면 over */
  drop: (i: FileItem) => DropProps
  over?: string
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

  const { openWith, checkboxes, showExt, relativeDate, sortKey, sortDesc } = p.settings
  const single = openWith === 'single'
  const check = (i: FileItem, index: number) => checkboxes && (
    <input type="checkbox" tabIndex={-1} aria-label={t('{0} 선택', i.name)} checked={p.selected.has(i.path)} readOnly
      onMouseDown={(e) => { e.stopPropagation(); if (e.button === 0) p.onPick(index, { ctrl: true, shift: e.shiftKey }) }} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} />
  )
  // 이미 고른 항목을 누르면 여러 개를 함께 끌 수 있도록, 고르기는 손을 뗄 때 한다
  const later = useRef(-1)
  const cell = (i: FileItem, index: number) => ({
    role: 'row', 'aria-selected': p.selected.has(i.path), 'aria-rowindex': index + 1, 'data-tip': [i.name, kind(i), ...(i.isDir ? [] : [size(i.size)]), date(i.mtime, relativeDate)].join('\n'),
    onMouseDown: (e: MouseEvent) => {
      if (e.button !== 0) return
      const plain = !e.ctrlKey && !e.metaKey && !e.shiftKey
      later.current = plain && p.selected.has(i.path) && p.selected.size > 1 ? index : -1
      if (later.current < 0) p.onPick(index, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })
    },
    onClick: (e: MouseEvent) => {
      if (later.current === index) p.onPick(index, { ctrl: false, shift: false })
      later.current = -1
      if (single && !e.shiftKey && !e.ctrlKey && !e.metaKey) p.onOpen(i, false)
    },
    draggable: true,
    onDragStart: (e: DragEvent) => { later.current = -1; p.onDrag(index, e) },
    onDragEnd: p.onDragEnd,
    ...(i.isDir ? p.drop(i) : {}),
    onDoubleClick: (e: MouseEvent) => { if (!single || e.ctrlKey || e.metaKey) p.onOpen(i, e.ctrlKey || e.metaKey) },
    onContextMenu: (e: MouseEvent) => p.onMenu(e, index),
  })
  const cls = (i: FileItem, index: number) => `${p.selected.has(i.path) ? ' sel' : ''}${index === p.cursor ? ' cursor' : ''}${p.cut.has(i.path) ? ' cut' : ''}${p.over === i.path ? ' over' : ''}`
  return (
    <>
      {!tile && (
        <div className="cols head">
          {COLS.map(([k, ko]) => [k, t(ko)] as const).map(([k, label]) => <div key={k}><button type="button" onClick={() => p.onSort(k)} aria-label={t('{0}순으로 정렬', label)}>{label}{sortKey === k ? (sortDesc ? ' ↓' : ' ↑') : ''}</button></div>)}
        </div>
      )}
      <div ref={box} className="scroll" role="grid" aria-label={t('파일 목록')} aria-multiselectable="true" aria-rowcount={p.items.length}>
        <div className="inner" style={{ height: v.getTotalSize() }}>
          {v.getVirtualItems().flatMap((line) =>
            p.items.slice(line.index * columns, (line.index + 1) * columns).map((i, c) => {
              const index = line.index * columns + c
              if (!tile) {
                return (
                  <div key={i.path} {...cell(i, index)} className={`cols row${cls(i, index)}`} style={{ top: line.start }}>
                    <div className="name" role="gridcell">{check(i, index)}<FileIcon name={i.name} isDir={i.isDir} /><span className="clip">{shownName(i, showExt)}</span></div>
                    <div className="clip" role="gridcell">{date(i.mtime, relativeDate)}</div><div className="clip" role="gridcell">{kind(i)}</div><div role="gridcell">{i.isDir ? '' : size(i.size)}</div>
                  </div>
                )
              }
              const w = 100 / columns
              return (
                <div key={i.path} {...cell(i, index)} className={`tile${cls(i, index)}`} style={{ top: line.start, left: `calc(${c * w}% + ${(c * GAP) / columns}px)`, width: `calc(${w}% - ${(GAP * (columns - 1)) / columns}px)` }}>
                  {check(i, index)}<FileIcon name={i.name} isDir={i.isDir} size={44} />
                  <div role="gridcell"><div className="clip">{shownName(i, showExt)}</div><small className="clip">{i.isDir ? t('폴더') : `${kind(i)}, ${size(i.size)}`}</small></div>
                </div>
              )
            }),
          )}
        </div>
      </div>
    </>
  )
}
