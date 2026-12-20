import { openKind } from '../shared/open.ts'

const P = {
  back: 'M19 12H5M11 6l-6 6 6 6', forward: 'M5 12h14M13 6l6 6-6 6', up: 'M12 19V5M6 11l6-6 6 6',
  refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 3.5V8h-4.5',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  newFolder: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM12 10.5v5M9.5 13h5',
  upload: 'M12 15V4M7.5 8.5L12 4l4.5 4.500M4 15v4h16v-4', download: 'M12 4v11M7.5 10.5L12 15l4.5-4.500M4 15v4h16v-4',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5', paste: 'M9 4h6v3H9zM9 5H5v15h14V5h-4', rename: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', chevron: 'M9 6l6 6-6 6',
  search: 'M4 10.500a6.500 6.500 0 1 0 13 0 6.500 6.500 0 1 0-13 0M15.500 15.500L20.500 20.500', open: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
  nas: 'M5 4h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 13h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zM7 7.5h.01M7 16.5h.01',
}
export type IconName = keyof typeof P
/** 옅게 칠하는 면. 선과 겹쳐 두 톤으로 보인다 */
const TINT: Partial<Record<IconName, string>> = {
  newFolder: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  upload: 'M4 15h16v4H4z', download: 'M4 15h16v4H4z', copy: 'M9 9h11v11H9z', paste: 'M5 5h14v15H5z', rename: 'M4 20h4L19 9l-4-4L4 16z', remove: 'M6 7h12l-1 13H7z',
  nas: 'M5 4h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 13h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z',
  search: 'M4 10.500a6.500 6.500 0 1 0 13 0 6.500 6.500 0 1 0-13 0',
}
export function Icon({ name, size = 18, color }: { name: IconName; size?: number; color?: string }) {
  return <svg className={`icon i-${name}`} style={color ? { color } : undefined} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">{TINT[name] && <path className="tint" d={TINT[name]} />}<path d={P[name]} /></svg>
}
/** 앱 아이콘(scripts/icons.ts)과 같은 모양 */
export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32">
      <rect x="1" y="1" width="30" height="30" rx="7" fill="#005fb8" />
      {[[6, '#fff'], [17, '#bfe0fb']].map(([y, c]) => <g key={y}><rect x="5" y={y} width="22" height="9" rx="2.500" fill={c as string} /><circle cx="9.500" cy={Number(y) + 4.5} r="1.600" fill="#005fb8" /><path d={`M14 ${Number(y) + 4.5}h9`} stroke="#005fb8" strokeWidth="2" strokeLinecap="round" /></g>)}
    </svg>
  )
}
const FOLDER = 'M3 6a2 2 0 0 1 2-2h4.2l2 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'
const DOC = 'M6 2.5h8l5 5V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5zM8 11v1.5h8V11zM8 15v1.5h6V15z'
const PLAY = 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9.500 8v8l7-4z'
const NOTE = 'M9 4.500L20 2.500v13.200a3 3 0 1 1-2-2.800V7.700l-7 1.300v8.700a3 3 0 1 1-2-2.800z'
const PIC = 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5.5 17.5h13l-4.2-6-3.3 4.3-2-2.300zM8 7.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z'
export function FileIcon({ name, isDir, size = 20 }: { name: string; isDir: boolean; size?: number }) {
  const k = isDir ? undefined : openKind(name)
  const shape = isDir ? FOLDER : k === 'image' || /\.(heic|heif|tiff?|raw|cr2|nef|arw)$/i.test(name) ? PIC : k === 'video' || /\.(avi|wmv|flv|mpe?g|ts|m2ts|3gp)$/i.test(name) ? PLAY : k === 'audio' ? NOTE : DOC
  return <svg className={`file ${isDir ? 'dir' : (k ?? '')}`} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"><path fillRule="evenodd" d={shape} /></svg>
}
