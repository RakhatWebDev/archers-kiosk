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
      {__DEMO__ && (
        <p style={{ padding: '9px 16px', background: '#1F1514', color: '#fff', textAlign: 'center', font: '500 14px/1.35 var(--font-ui)' }}>
          Превью, данные вымышленные. <a href="#/dev-kiosk" style={{ fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>Открыть киоск с этими изменениями</a>
        </p>
      )}
      <Admin key={`${old}-${n}`} db={db} />
      {!__DEMO__ && (
        <DevBar low onClock={() => { setClockOffset(devOffset()); setN((x) => x + 1) }}>
          <label><input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} /> Старая БД (без таблицы скидок)</label>
        </DevBar>
      )}
    </>
  )
}
