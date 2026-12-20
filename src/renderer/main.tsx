import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import type { State } from '../shared/api.ts'

const first: State = await window.nas.state()
document.documentElement.classList.add(window.nas.platform)
createRoot(document.getElementById('root')!).render(<App first={first} />)
