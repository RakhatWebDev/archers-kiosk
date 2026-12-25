import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { serverNow } from './data'
import { fetchMenuRows } from './sync'
import { rowsToMenu } from './menuRows'
import type { Rule } from './discount'
import { backLabel, errText, openStatus, type Call } from './adminMath'
import { closeNow as closeNowOverride, closeNowForeverWhy, closeNowUntil, overrideActive } from './hours'
import type { Splash as SplashSetting } from './splash'
import DiscountPanel from './admin/DiscountPanel'
import DrinkPanel from './admin/DrinkPanel'
import Drinks, { type Data, type Edit, type Panel } from './admin/Drinks'
import GuestView from './admin/GuestView'
import Journal from './admin/Journal'
import Mods from './admin/Mods'
import Orders from './admin/Orders'
import Report from './admin/Report'
import Settings, { type HoursActions } from './admin/Settings'
import Splash from './admin/Splash'
import { Icon, useConfirm, useToast, type Db, type Err } from './admin/ui'
import './admin/admin.css'

const TABS = [['orders', 'Заказы'], ['report', 'Отчёт'], ['menu', 'Меню'], ['splash', 'Заставка'], ['settings', 'Настройки']] as const
type Tab = (typeof TABS)[number][0]
const NO_MENU = { products: [], mods: [] }

// The owner's admin, in the look of the barista's window (next/Crew.tsx, crew.css): the day's orders, the report, the menu with its prices, discounts and
// stop-list, the splash, the opening hours and settings on the server. Its own copy of the menu: the admin never touches the kiosk's live menu.
// db: the Supabase client, or the in-memory fake of the offline #/dev-admin.
export default function Admin({ db = supabase }: { db?: Db }) {
  const [data, setData] = useState<Data>()
  const [loadError, setLoadError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('orders')
  const [part, setPart] = useState<'drinks' | 'mods'>('drinks')   // of «Меню»
  const [now, setNow] = useState(serverNow)
  const [rev, setRev] = useState(0)
  const [saving, setSaving] = useState(0)   // switches stay disabled while a call is out
  const [panel, setPanel] = useState<Panel | null>(null)
  const [edit, setEdit] = useState<Edit | null>(null)
  const [journal, setJournal] = useState(false)
  const [guest, setGuest] = useState(false)
  const [splash, setSplash] = useState<SplashSetting | null>(null)   // «Заставка» before «Сохранить»: a look at another tab keeps it
  const [toast, toastEl] = useToast()
  const [ask, askEl] = useConfirm()

  // the discount statuses change with the clock alone: re-read it every 15 s and on coming back to the tab
  useEffect(() => {
    const t = () => setNow(serverNow())
    const id = setInterval(t, 15_000)
    const vis = () => document.visibilityState === 'visible' && t()
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [])

  // the phone's browser bar in the admin's colour, not in the kiosk's wine
  useEffect(() => {
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'), was = bar?.content
    if (bar) bar.content = '#8A5434'
    return () => { if (bar) bar.content = was! }
  }, [])

  const loads = useRef(0)
  const load = useCallback(async () => {
    const n = ++loads.current   // two quick saves: only the last re-read may set the screen
    try {
      const rows = await fetchMenuRows(db)
      const next = { ...rowsToMenu(rows), rows }
      if (n !== loads.current) return
      setData(next)
      setLoadError(null)
    } catch (e) {
      if (n === loads.current) setLoadError(errText({ code: (e as { code?: string }).code, message: e instanceof Error ? e.message : String(e) }))
    }
  }, [db])
  // oxlint-disable-next-line react/set-state-in-effect -- the first read: load() sets state only after its await
  useEffect(() => void load(), [load])

  /**
   * The calls one by one; then a re-read either way, so the screen shows what the server has. undo: the inverse calls.
   * onError: a form that shows the error itself returns true, and the page's error line stays empty.
   */
  async function run(calls: Call[], text: string, undo?: Call[], onError?: (e: Err) => boolean): Promise<boolean> {
    setMsg(null)
    setSaving((n) => n + 1)
    let error: Err | null = null
    let done = 0   // calls the server took before an error (they stay applied)
    for (const c of calls) {
      try {
        error = (await db.rpc(c.fn, c.args)).error
      } catch (e) {
        error = { message: e instanceof Error ? e.message : String(e) }
      }
      if (error) break
      done++
    }
    await load()
    setSaving((n) => n - 1)
    setNow(serverNow())
    setRev((r) => r + 1)
    if (error) {
      if (onError?.(error)) return false
      setMsg(done ? `Сохранено ${done} из ${calls.length}, остальное не сохранилось: ${errText(error)}` : `Не сохранилось: ${errText(error)}`)
      return false
    }
    toast(text, undo && (() => void run(undo, `Отменено: ${text}`)))
    return true
  }

  const show = (t: Tab) => { setTab(t); setMsg(null); scrollTo(0, 0) }   // an old error must not read as one on the new tab

  // The old «Пауза» switch is now «Закрыть сейчас»: an override that ends by itself at the next opening. The old
  // kiosk_paused (a cached old admin can still set it) has no end, so only «Снять паузу» here lifts it.
  const status = data && openStatus(data.hours, data.override, data.oldPause, now)
  const inForce = () => (data?.override && overrideActive(data.override, serverNow()) ? data.override : null)   // what «Отменить» puts back
  const actions: HoursActions = {
    async closeNow() {
      if (!data) return
      const t = serverNow()
      const o = closeNowOverride(data.hours, t)
      const until = closeNowUntil(data.hours, t)
      if (!(await ask({
        title: 'Закрыть киоск сейчас?',
        text: `Гости увидят «Мы закрыты»; кто уже выбирает, закончит заказ. ${until
          ? `Новые заказы не принимаются до ${until}, потом киоск откроется сам по графику.`
          : `${closeNowForeverWhy(data.hours, t)}, поэтому он откроется, только когда вы нажмёте «Открыть киоск».`}`,
        yes: 'Закрыть',
      }))) return
      const was = inForce()
      await run([{ fn: 'set_override', args: { p_override: o } }], 'Киоск закрыт', [{ fn: 'set_override', args: { p_override: was } }])
    },
    async cancel() {
      const was = inForce()
      await run([{ fn: 'set_override', args: { p_override: null } }], was?.kind === 'closed' ? 'Закрытие отменено' : 'Киоск снова работает по графику',
        [{ fn: 'set_override', args: { p_override: was } }])
    },
    async liftPause() {
      await run([{ fn: 'set_paused', args: { p_paused: false } }], 'Пауза снята', [{ fn: 'set_paused', args: { p_paused: true } }])
    },
  }

  const m = data?.menu
  return (
    <div className="adm crew look-steklo">
      <header className="ord-head a-top">
        <h1>Админка</h1>
        <div className="a-top-tools">
          {status && (
            <button type="button" className={`btn-outline a-pill${status.open ? ' is-open' : ''}`} onClick={() => show('settings')} aria-label={`${status.text}. Режим работы`}>
              <i aria-hidden="true" /><span className="a-pill-slim">{status.open ? 'Открыто' : 'Закрыто'}</span><span className="a-pill-wide">{status.text}</span>
            </button>
          )}
          {data && <button type="button" className="btn-outline a-round" title="Журнал изменений" aria-label="Журнал" onClick={() => setJournal(true)}><Icon name="journal" /></button>}
        </div>
        <nav className="stf-tabs" aria-label="Разделы">
          {TABS.map(([k, t]) => <button key={k} type="button" aria-current={tab === k ? 'page' : undefined} onClick={() => show(k)}>{t}</button>)}
        </nav>
      </header>
      <div className="a-page">
        {/* closed by hand: said on every tab, or the owner forgets it; «Настройки» begins with it anyway */}
        {(status?.manual === 'pause' || status?.manual === 'closed') && tab !== 'settings' && (
          <div className="a-shut" role="note">
            <p>{status.text}</p>
            <button type="button" className="a-btn a-btn-outline a-btn-sm" disabled={saving > 0} onClick={() => void (status.manual === 'pause' ? actions.liftPause() : actions.cancel())}>
              {status.manual === 'pause' ? 'Снять паузу' : backLabel(data!.hours, status.manual, now)}
            </button>
          </div>
        )}
        {loadError && (
          <div role="alert" className="a-shut">
            <p>Не удалось загрузить меню: {loadError}</p>
            <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={load}>Повторить</button>
          </div>
        )}
        {/* sticky: the admin edits far down the list, an error at the top of the page would go unseen */}
        {msg && <p role="alert" className="a-msg">{msg}</p>}

        {!data && !loadError && <p className="a-empty a-loading">Загружаем…</p>}
        {/* after the menu: what may be asked about discounts depends on the database; a menu that failed hides neither */}
        {(data || loadError) && (tab === 'orders' ? <Orders db={db} menu={m ?? NO_MENU} open={status?.open ?? false} canDiscount={data?.canDiscount} />
          : tab === 'report' && <Report db={db} products={m?.products ?? []} canDiscount={data?.canDiscount} />)}
        {tab === 'menu' && data && (
          <div className="a-parts" role="group" aria-label="Что в меню">
            {([['drinks', 'Напитки'], ['mods', 'Добавки']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={part === k} onClick={() => setPart(k)}>{t}</button>)}
          </div>
        )}
        {m && data && (tab === 'menu'
          ? part === 'drinks'
            ? <Drinks data={data} now={now} busy={saving > 0} ask={ask} run={run} onPanel={setPanel} onEdit={setEdit} onGuest={() => setGuest(true)} />
            : <Mods data={data} busy={saving > 0} ask={ask} run={run} />
          : tab === 'splash'
            ? <Splash menu={m} saved={data.splash} can={data.canSplash} draft={splash} onDraft={setSplash} busy={saving > 0} run={run} />
            : tab === 'settings' && <Settings db={db} rows={data.rows} hours={data.hours} override={data.override} oldPause={data.oldPause} now={now}
                busy={saving > 0} rev={rev} ask={ask} run={run} actions={actions} />
        )}
        {(tab === 'menu' || tab === 'splash' || tab === 'settings') && <p className="a-hint a-foot">Киоск показывает изменения, когда возвращается на заставку, или в течение 5 минут.</p>}
      </div>

      {panel && m && (
        <DiscountPanel key={panel.ids.join()} products={panel.ids.map((id) => m.products.find((p) => p.id === id)!).filter(Boolean)}
          kicker={panel.kicker} now={now} ask={ask} onClose={() => setPanel(null)}
          onSave={(ids, rule, text) => {
            // the inverse: every drink back to its own rule before, one call per distinct rule
            const groups = new Map<string, { rule: Rule | null; ids: string[] }>()
            for (const id of ids) {
              const before = m.products.find((p) => p.id === id)?.disc ?? null
              const k = JSON.stringify(before)
              const g = groups.get(k) ?? { rule: before, ids: [] }
              g.ids.push(id)
              groups.set(k, g)
            }
            const undo = [...groups.values()].map((g): Call => ({ fn: 'set_discount', args: { p_product_ids: g.ids, p_rule: g.rule } }))
            return run([{ fn: 'set_discount', args: { p_product_ids: ids, p_rule: rule } }], text, undo)
          }} />
      )}
      {edit && m && (
        <DrinkPanel key={edit.raw?.id ?? `new-${edit.cat}`} raw={edit.raw} cat={edit.cat} catName={m.cats.find((c) => c.id === edit.cat)?.name.ru ?? ''}
          groups={m.groups} db={db} ask={ask} run={run} onClose={() => setEdit(null)}
          drink={m.products.find((p) => p.id === edit.raw?.id)} now={now} onDiscount={data!.canDiscount ? (id) => { setEdit(null); setPanel({ ids: [id] }) } : undefined} />
      )}
      {journal && m && data && (
        <Journal db={db} menu={m} rows={data.rows} paused={data.oldPause} rev={rev} busy={saving > 0} ask={ask} onClose={() => setJournal(false)}
          run={(calls, text) => run(calls, text)} />
      )}
      {guest && m && <GuestView menu={data!.canDiscount ? m : { ...m, products: m.products.map((p) => ({ ...p, disc: undefined })) }} now={now} onClose={() => setGuest(false)} />}
      {toastEl}
      {askEl}
    </div>
  )
}
