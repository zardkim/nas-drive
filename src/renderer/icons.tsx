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
  cut: 'M4.500 6.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M4.500 17.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M9 8.300L20 18M9 15.700L20 6', computer: 'M4 4.500h16a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5.500a1 1 0 0 1 1-1zM12 16v3.500M8 19.500h8', link: 'M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1', globe: 'M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17', uploadFolder: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.500h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM12 16v-5.500M9.500 12.700L12 10.300l2.500 2.400',
  sidebar: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 5v14M5.500 9H7M5.500 12H7', split: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM12 5v14M6 9h3M15 9h3', copyTo: 'M4 5h7v14H4zM14 12h7M18 8.500l3.500 3.500-3.500 3.500', moveTo: 'M4 5h7v14H4zM14 12h7M18 8.500l3.500 3.500-3.500 3.500M7.500 9v6',
  panel: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM15 5v14M17.500 9h1M17.500 12h1', tiles: 'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z',
  online: 'M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0M8 12.300l2.800 2.800L16 9.500', offline: 'M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0M9 9l6 6M15 9l-6 6',
  star: 'M12 3.800l2.500 5.300 5.800.7-4.300 4 1.200 5.700L12 16.600l-5.200 2.900 1.200-5.700-4.300-4 5.800-.7z', starred: 'M12 3.800l2.500 5.300 5.800.7-4.300 4 1.200 5.700L12 16.600l-5.200 2.900 1.200-5.700-4.300-4 5.800-.7z', down: 'M12 5v14M6 13l6 6 6-6',
  play: 'M7 4.5v15l12-7.500z', pause: 'M8 5v14M16 5v14', volume: 'M4 9.500h3.500L12 5.500v13l-4.500-4H4zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11', mute: 'M4 9.500h3.500L12 5.500v13l-4.500-4H4zM16 9.500l5 5M21 9.500l-5 5', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  check: 'M5 12.500l4.500 4.500L19 7.500', warn: 'M12 4L21.500 20h-19zM12 10v4.500M12 17.200h.01', folder: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.500h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z', files: 'M8 3h7l4 4v10H8zM15 3v4h4M5 7v14h10',
  power: 'M12 3.500v8M7 6.500a7.500 7.500 0 1 0 10 0', tray: 'M4 13v6h16v-6M4 13l2.500-8h11L20 13M4 13h4.500l1.500 2.500h4l1.500-2.500H20', tabs: 'M3 19V6h7l1.500 3H21v10zM13 6h3.500M19 6h2', click: 'M9 9l10.500 4-4.500 2-2 4.500zM9 3v2.500M3 9h2.500M4.800 4.800l1.700 1.700M13.200 4.800l-1.700 1.700', tree: 'M5 4v13a2 2 0 0 0 2 2h4M5 9h6M14 6h6v6h-6zM14 16h6v5h-6z',
  palette: 'M12 3.500a8.500 8.500 0 1 0 0 17c1.500 0 2-1 1.600-2.200-.5-1.500.4-2.800 2-2.800h2.400c1.600 0 2.500-1.500 2.500-3.500 0-4.700-3.800-8.500-8.500-8.500zM8 11h.01M11 7.500h.01M15.500 8.500h.01', eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM9.200 12a2.800 2.800 0 1 0 5.600 0 2.800 2.800 0 1 0-5.600 0', hidden: 'M4 4l16 16M9.500 5.900A9 9 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-3 3.700M6 8a16 16 0 0 0-3.500 4S6 18.500 12 18.500a9 9 0 0 0 4-.9',
  ext: 'M6 3h8l5 5v13H6zM14 3v5h5M9 17h.01M12 17h4', foldersFirst: 'M3 10V4h5l1.500 1.500H15V10zM3 15h14M3 20h9M20 4v15M17.500 16.500L20 19l2.500-2.500', checkbox: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 12l3 3 5.500-6', compact: 'M4 5h16M4 9.700h16M4 14.300h16M4 19h16', clock: 'M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0M12 7v5.200l3.500 2', info: 'M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0M12 11v5.500M12 7.700h.01',
  cloud: 'M7 19h10.500a4 4 0 0 0 .6-7.950A6 6 0 0 0 6.300 9.100 5 5 0 0 0 7 19z',
  tools: 'M3.500 9h17v10h-17zM8.500 9V6.500h7V9M3.500 13.500h17M10.500 12.500v2.500M13.500 12.500v2.500', filter: 'M4 5h16l-6 7.500V19l-4-2v-4.500z', archive: 'M4 4h16v4H4zM5 8v12h14V8M10 12h4',
  help: 'M3.500 12a8.500 8.500 0 1 0 17 0 8.500 8.500 0 1 0-17 0M9.600 9.700a2.500 2.500 0 1 1 3.500 2.300c-.7.300-1.100.8-1.100 1.600M12 16.500h.01',
  shield: 'M12 3l7.500 3v5.500c0 4.500-3 7.800-7.500 9.500-4.500-1.700-7.500-5-7.500-9.500V6z', database: 'M4 6.500a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6.500v11c0 1.700 3.600 3 8 3s8-1.300 8-3v-11M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3', exportTo: 'M12 14V3.500M8 7.500l4-4 4 4M7 11H5v9.500h14V11h-2', importFrom: 'M12 3.500V14M8 10l4 4 4-4M7 8H5v12.500h14V8h-2', pulse: 'M3 12.500h4l2.500-7 4.500 13 2.500-6H21', update: 'M4 12a8 8 0 0 1 14-5.300L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.300L4 15M4 20v-5h5', lock: 'M6 11h12v9.500H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
}
export type IconName = keyof typeof P
/** 옅게 칠하는 면. 선과 겹쳐 두 톤으로 보인다 */
const TINT: Partial<Record<IconName, string>> = {
  newFolder: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  upload: 'M4 15h16v4H4z', download: 'M4 15h16v4H4z', copy: 'M9 9h11v11H9z', paste: 'M5 5h14v15H5z', rename: 'M4 20h4L19 9l-4-4L4 16z', remove: 'M6 7h12l-1 13H7z',
  nas: 'M5 4h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 13h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z',
  tools: 'M3.500 9h17v10h-17z', archive: 'M5 8v12h14V8z',
  search: 'M4 10.500a6.500 6.500 0 1 0 13 0 6.500 6.500 0 1 0-13 0', cloud: 'M7 19h10.500a4 4 0 0 0 .6-7.950A6 6 0 0 0 6.300 9.100 5 5 0 0 0 7 19z',
  computer: 'M4 4.500h16a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5.500a1 1 0 0 1 1-1z', uploadFolder: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.500h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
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
