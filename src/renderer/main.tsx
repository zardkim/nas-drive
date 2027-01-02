import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import type { State } from '../shared/api.ts'

const first: State = await window.nas.state()
document.documentElement.classList.add(window.nas.platform)
createRoot(document.getElementById('root')!).render(<App first={first} />)
// 첫 화면이 그려진 다음 틀에 드라이브 연결을 시작한다
requestAnimationFrame(() => setTimeout(() => void window.nas.shown().catch(() => {}), 0))
