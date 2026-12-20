// 디자인(design/explorer.dc.html)의 테마 값. 화면은 이 값을 CSS 변수로 쓴다.
const WIN = { font: '"Segoe UI Variable Text", "Segoe UI", "Malgun Gothic", "Noto Sans KR", sans-serif', r: '4px', rl: '8px', stroke: '1.5', rowH: '34px', menuH: '34px' }
const MAC = { font: '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif', r: '7px', rl: '12px', stroke: '1.8', rowH: '30px', menuH: '28px' }
export const THEMES = {
  'win-light': { ...WIN, bg: '#f3f3f3', bar: '#e9eef4', side: '#f7f7f7', surface: '#ffffff', field: '#ffffff', pop: '#fbfbfb', text: '#1b1b1b', sub: '#5c5c5c', line: '#dedede', edge: '#8a8a8a', seg: '#ededed', segOn: '#ffffff', track: '#cfd4da', accent: '#005fb8', onAccent: '#ffffff', link: '#005fb8', soft: '#e3e8ee', sel: '#d6e8f8', onSel: '#1b1b1b', selSub: '#4a4a4a', selIcon: '#005fb8', selFolder: '#e9a820', folder: '#e9a820', danger: '#b3261e' },
  'win-dark': { ...WIN, bg: '#202020', bar: '#1a1f25', side: '#202020', surface: '#272727', field: '#313131', pop: '#2c2c2c', text: '#ffffff', sub: '#c2c2c2', line: '#414141', edge: '#8f8f8f', seg: '#1d1d1d', segOn: '#434343', track: '#4b4b4b', accent: '#60cdff', onAccent: '#00263a', link: '#60cdff', soft: '#363b40', sel: '#1f4a61', onSel: '#ffffff', selSub: '#dbe7ee', selIcon: '#60cdff', selFolder: '#f5c04a', folder: '#f5c04a', danger: '#ff9d96' },
  'mac-light': { ...MAC, bg: '#ececef', bar: '#e4e4e8', side: '#ededf1', surface: '#ffffff', field: '#ffffff', pop: '#f6f6f8', text: '#1d1d1f', sub: '#5f5f64', line: '#d5d5da', edge: '#8c8c92', seg: '#e8e8ec', segOn: '#ffffff', track: '#c9c9cf', accent: '#0a66d6', onAccent: '#ffffff', link: '#0a66d6', soft: '#d9dae0', sel: '#0a66d6', onSel: '#ffffff', selSub: '#ffffff', selIcon: '#ffffff', selFolder: '#ffffff', folder: '#4aa8e8', danger: '#b3201a' },
  'mac-dark': { ...MAC, bg: '#28282b', bar: '#353538', side: '#29292c', surface: '#1e1e20', field: '#38383c', pop: '#303034', text: '#f5f5f7', sub: '#b4b4ba', line: '#46464b', edge: '#8e8e94', seg: '#313135', segOn: '#5a5a60', track: '#55555b', accent: '#0a66d6', onAccent: '#ffffff', link: '#6cb3ff', soft: '#424248', sel: '#0a5fc8', onSel: '#ffffff', selSub: '#ffffff', selIcon: '#ffffff', selFolder: '#ffffff', folder: '#5fb8f2', danger: '#ff9c94' },
}
/** NAS 아이콘 색. 저장은 순번으로 한다 */
export const NAS_COLORS = [
  { name: '파랑', light: '#0067c0', dark: '#5ab0ff' }, { name: '주황', light: '#c2570c', dark: '#ff9f5a' }, { name: '초록', light: '#1a7f37', dark: '#5fd08a' }, { name: '보라', light: '#7c3aed', dark: '#b99aff' },
  { name: '분홍', light: '#c2185b', dark: '#ff8ac2' }, { name: '청록', light: '#0b7a75', dark: '#4fd6cd' }, { name: '노랑', light: '#8f6200', dark: '#f2cc60' }, { name: '빨강', light: '#c62828', dark: '#ff8080' },
]
/** 아직 쓰지 않은 색. 다 썼으면 가장 적게 쓴 색 */
export function freeColor(used: (number | undefined)[]): number {
  const count = NAS_COLORS.map((_, i) => used.filter((u) => u === i).length)
  return count.indexOf(Math.min(...count))
}
export type ThemeKey = keyof typeof THEMES
export function themeKey(skin: 'auto' | 'win' | 'mac', dark: boolean, platform: string): ThemeKey {
  const s = skin === 'auto' ? (platform === 'darwin' ? 'mac' : 'win') : skin
  return `${s}-${dark ? 'dark' : 'light'}`
}
