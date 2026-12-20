const P = {
  back: 'M19 12H5M11 6l-6 6 6 6', forward: 'M5 12h14M13 6l6 6-6 6', up: 'M12 19V5M6 11l6-6 6 6',
  refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 3.5V8h-4.5',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  newFolder: 'M3 18V6a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM12 10.5v5M9.5 13h5',
  upload: 'M12 15V4M7.5 8.5L12 4l4.5 4.500M4 15v4h16v-4', download: 'M12 4v11M7.5 10.5L12 15l4.5-4.500M4 15v4h16v-4',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5', paste: 'M9 4h6v3H9zM9 5H5v15h14V5h-4', rename: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', chevron: 'M9 6l6 6-6 6',
  nas: 'M5 4h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 13h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zM7 7.5h.01M7 16.5h.01',
}
export type IconName = keyof typeof P
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"><path d={P[name]} /></svg>
}
const FOLDER = 'M3 6a2 2 0 0 1 2-2h4.2l2 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'
const DOC = 'M6 2.5h8l5 5V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5zM8 11v1.5h8V11zM8 15v1.5h6V15z'
const PIC = 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5.5 17.5h13l-4.2-6-3.3 4.3-2-2.300zM8 7.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z'
export function FileIcon({ name, isDir, size = 20 }: { name: string; isDir: boolean; size?: number }) {
  const pic = !isDir && /\.(jpe?g|png|gif|webp|heic|bmp|tiff?|svg|raw|cr2|nef|arw)$/i.test(name)
  return <svg className={isDir ? 'file dir' : 'file'} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"><path fillRule="evenodd" d={isDir ? FOLDER : pic ? PIC : DOC} /></svg>
}
