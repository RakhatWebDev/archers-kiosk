import { useEffect, useState } from 'react'
import Kiosk from './Kiosk'
import Bar from './Bar'
import Admin from './Admin'
import { Mark } from './Drink'

// Routes: / kiosk, #/bar barista screen, #/demo both side by side for showing the owner on a laptop.
export default function App() {
  const [route, setRoute] = useState(location.hash)
  useEffect(() => {
    const f = () => setRoute(location.hash)
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  if (route === '#/bar') return <Bar />
  if (route === '#/admin') return <Admin />
  if (route === '#/demo') return <Demo />
  return <Kiosk />
}

const DEVICES = { phone: [390, 844], tablet: [820, 1180] } as const

function Demo() {
  const [device, setDevice] = useState<keyof typeof DEVICES>('tablet')
  const [vh, setVh] = useState(innerHeight)
  useEffect(() => {
    const f = () => setVh(innerHeight)
    addEventListener('resize', f)
    return () => removeEventListener('resize', f)
  }, [])
  const [w, h] = DEVICES[device]
  const scale = Math.min(1, (vh - 110) / (h + 20))

  return (
    <div className="h-dvh flex flex-col bg-[#E6DACA] text-ink font-ui">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
        <div className="flex items-center gap-2 text-primary">
          <Mark className="w-9" />
          <h1 className="font-display text-2xl">Archer's Coffee: прототип киоска</h1>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted">Экран</span>
          <div className="seg seg-sm">
            {(Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((d) => (
              <button key={d} aria-pressed={device === d} onClick={() => setDevice(d)}>{d === 'phone' ? 'Телефон' : 'Планшет'}</button>
            ))}
          </div>
        </div>
        <nav className="flex gap-4 text-sm ml-auto">
          <a className="underline" href="#/" target="_blank" rel="noreferrer">Киоск отдельно</a>
          <a className="underline" href="#/bar" target="_blank" rel="noreferrer">Бариста отдельно</a>
          <a className="underline" href="#/admin" target="_blank" rel="noreferrer">Админка</a>
        </nav>
      </header>
      <main className="flex-1 min-h-0 flex gap-6 px-6 pb-6">
        <div className="shrink-0" style={{ width: (w + 20) * scale, height: (h + 20) * scale }}>
          <iframe
            key={device}
            src="#/"
            title="Киоск"
            className="rounded-[34px] border-[10px] border-[#2B1B1E] bg-[#2B1B1E] origin-top-left"
            style={{ width: w + 20, height: h + 20, transform: `scale(${scale})` }}
          />
        </div>
        <iframe src="#/bar" title="Экран бариста" className="flex-1 min-w-0 h-full rounded-2xl border border-line bg-bg" />
      </main>
    </div>
  )
}
