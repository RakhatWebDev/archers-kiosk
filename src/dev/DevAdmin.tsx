// DEV only (#/dev-admin): the admin on the in-memory fake, no session and no network. «Старая БД» swaps in a fake
// without the discounts table, as before the migration.
import { useMemo, useState } from 'react'
import Admin from '../Admin'
import { setClockOffset } from '../data'
import { createFakeDb, devDb } from './fakeDb'
import { DevBar } from './DevBar'
import { devOffset, readDev } from './seedRows'

export default function DevAdmin() {
  const [old, setOld] = useState(false)
  const [n, setN] = useState(() => (setClockOffset(devOffset()), 0))   // a new clock re-mounts the admin, so every status reads it at once
  const db = useMemo(() => (old ? createFakeDb({ oldDb: true, off: readDev().off }) : devDb()), [old])
  return (
    <>
      <Admin key={`${old}-${n}`} db={db} />
      <DevBar onClock={() => { setClockOffset(devOffset()); setN((x) => x + 1) }} />
      <label style={{ position: 'fixed', right: 8, bottom: 8, zIndex: 1000, font: '13px system-ui', background: 'rgb(20 20 20 / .88)', color: '#fff', padding: '6px 10px', borderRadius: 8 }}>
        <input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} /> Старая БД
      </label>
    </>
  )
}
