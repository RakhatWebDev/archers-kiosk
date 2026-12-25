// The drink editor: a new drink in a category, or an existing one. Names and descriptions (ru required), photo, sizes,
// badge, add-on groups, the barista's name. Saving is one save_product call (after the photo upload, if any).
import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { defaultTicket, type CatId, type L, type Menu, type Product } from '../data'
import { errText, num, parsePrice, type Call } from '../adminMath'
import type { MenuRows } from '../menuRows'
import type { Step } from './cutout/cutout'
import { StatusChip } from './DiscountPanel'
import { carriesFiles } from './photo'
import PhotoField, { savePhoto, type Photo } from './PhotoField'
import { useModalKeys, type AskFn, type Db, type RunFn } from './ui'

export type RawProduct = MenuRows['products'][number]
type Sizes = { id?: number; ml: number | null; price: number }[]
export type DrinkInput = {
  id?: string; category_id: string; name: L; description: L; badge: 'hit' | 'season' | null; ticket_name: string
  photo?: string | null; sizes: Sizes; groups: string[]
}

const LANGS = [['ru', 'Русский'], ['kk', 'Қазақша'], ['en', 'English']] as const
const len = (s: string) => [...s.trim()].length
const SEEN = 140 // the letters of a description that surely fit in its two lines on the kiosk (About in next/Stage.tsx); an iPad shows 147 to 190
const liveSizes = (r: RawProduct) => r.product_sizes.filter((s) => !s.archived).sort((a, b) => a.sort - b.sort)
const emptyL = (): L => ({ ru: '', kk: '', en: '' })

/** save_product's input for the drink as it is now: what «Отменить» saves back. */
function productInput(r: RawProduct): DrinkInput {
  return {
    id: r.id, category_id: r.category_id, name: r.name, description: r.description,
    badge: r.badge === 'hit' || r.badge === 'season' ? r.badge : null, ticket_name: r.ticket_name, photo: r.photo,
    sizes: liveSizes(r).map((s) => ({ id: s.id, ml: s.ml, price: s.price })),
    groups: r.product_modifier_groups.map((g) => g.group_id),
  }
}

// save_product's `invalid_input: <field>` → the form field it belongs to and what to say there
const SERVER: Record<string, [string, string]> = {
  name: ['name', 'Русское название обязательно, до 40 знаков'],
  description: ['description', 'Русское описание обязательно, до 200 знаков'],
  sizes: ['sizes', 'От 1 до 3 размеров, объём от 1 до 2000 мл'],
  price: ['sizes', 'Цена — целое число от 1 до 100 000'],
  badge: ['badge', 'Выберите значок ещё раз'],
  ticket_name: ['ticket', 'Не длиннее 60 знаков'],
  photo: ['photo', 'Фото не сохранилось, загрузите его ещё раз'],
  groups: ['groups', 'Отметьте добавки ещё раз'],
}

type SizeRow = { key: number; id?: number; ml: string; price: string }
let keys = 0   // React keys for size rows: a removed row must not hand its key (and its typed text) to the next one
const sizeRow = (id: number | undefined, ml: number | null, price: number | null): SizeRow =>
  ({ key: keys++, id, ml: ml === null ? '' : String(ml), price: price === null ? '' : num(price) })

export default function DrinkPanel({ raw, drink, now, cat, catName, groups, db, ask, run, onDiscount, onClose }: {
  raw?: RawProduct   // undefined: a new drink in `cat`
  drink?: Product   // the same drink as the menu has it: its discount
  now: number
  cat: CatId
  catName: string
  groups: Menu['groups']
  db: Db
  ask: AskFn
  run: RunFn
  onDiscount?: (id: string) => void   // undefined: a database without discounts
  onClose: () => void
}) {
  const [name, setName] = useState<L>(() => raw ? { ...emptyL(), ...raw.name } : emptyL())
  const [desc, setDesc] = useState<L>(() => raw ? { ...emptyL(), ...raw.description } : emptyL())
  const [sizes, setSizes] = useState<SizeRow[]>(() => raw ? liveSizes(raw).map((s) => sizeRow(s.id, s.ml, s.price)) : [sizeRow(undefined, null, null)])
  const [badge, setBadge] = useState<DrinkInput['badge']>(raw?.badge === 'hit' || raw?.badge === 'season' ? raw.badge : null)
  const [mods, setMods] = useState<string[]>(() => raw ? raw.product_modifier_groups.map((g) => g.group_id) : [])
  // the default name shows as the placeholder, so renaming the drink renames the barista's ticket too
  const [ticket, setTicket] = useState(() => raw && raw.ticket_name !== defaultTicket(raw.category_id as CatId, raw.name.ru) ? raw.ticket_name : '')
  const [photo, setPhoto] = useState<Photo>({ kind: 'keep' })
  const [step, setStep] = useState<Step | null>(null)
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [lang, setLang] = useState<keyof L>('ru')
  const box = useRef<HTMLElement>(null)
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(closing.current), []) // closed by hand first: the late timer must not close again
  const id = useId()

  const draft = { name, desc, sizes: sizes.map(({ id: i, ml, price }) => [i, ml, price]), badge, mods: [...mods].sort(), ticket, photo: photo.kind }
  const [start] = useState(() => JSON.stringify(draft))
  const dirty = JSON.stringify(draft) !== start

  async function close(then: () => void = onClose) {
    if (busy) return
    if (dirty && !saved && !(await ask({ title: 'Закрыть без сохранения?', text: 'Изменения в напитке пропадут.', yes: 'Закрыть', no: 'Остаться' }))) return
    then()
  }
  useModalKeys(box, () => void close())
  async function archive(r: RawProduct) {
    if (!(await ask({ title: `Убрать «${r.name.ru}» в архив?`, yes: 'В архив',
      text: 'Гости перестанут его видеть. Вернуть можно из «Архива» в конце списка: с ценами, фото и добавками.' }))) return
    const call = (a: boolean): Call => ({ fn: 'set_archived', args: { p_kind: 'product', p_id: r.id, p_archived: a } })
    if (await run([call(true)], `${r.name.ru}: в архиве`, [call(false)])) onClose()
  }

  // the form's own checks, the same limits save_product applies
  const check: Record<string, string> = {}
  if (!name.ru.trim()) check.name = 'Введите название по-русски'
  else if (LANGS.some(([k]) => len(name[k]) > 40)) check.name = 'Не длиннее 40 знаков'
  if (!desc.ru.trim()) check.description = 'Введите описание по-русски'
  else if (LANGS.some(([k]) => len(desc[k]) > 200)) check.description = 'Не длиннее 200 знаков'
  const sizeErr = (s: SizeRow) => {
    const p = parsePrice(s.price)
    if (p === null || p < 1) return 'Цена — целое число от 1 до 100 000'
    if (s.ml.trim() && !(/^\d{1,4}$/.test(s.ml.trim()) && +s.ml >= 1 && +s.ml <= 2000)) return 'Объём — от 1 до 2000 мл, или оставьте пустым'
    return ''
  }
  const badSize = sizes.find(sizeErr)
  if (badSize) check.sizes = sizeErr(badSize)
  if (len(ticket) > 60) check.ticket = 'Не длиннее 60 знаков'
  const shown = (k: string) => (tried ? check[k] : '') || errs[k] || ''

  // a file dropped anywhere else on the panel (or its scrim) must not open in the tab and lose the edit
  // ("not allowed" there; the photo area's own dragover runs first and has already said 'copy')
  const keep = (e: DragEvent) => {
    if (!carriesFiles(e.dataTransfer)) return
    if (e.type === 'dragover' && !e.defaultPrevented) e.dataTransfer.dropEffect = 'none'
    e.preventDefault()
  }

  async function save() {
    setTried(true)
    setErrs({})
    if (Object.keys(check).length) {
      if (check.name || check.description) setLang('ru')
      requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    setBusy(true)
    let url: string | null | undefined
    try {
      url = await savePhoto(db, photo, raw?.photo, raw?.id)
    } catch {
      setErrs({ photo: 'Не удалось загрузить фото. Проверьте интернет и нажмите «Сохранить» ещё раз' })
      return setBusy(false)
    }
    const input: DrinkInput = {
      ...(raw ? { id: raw.id } : {}),
      category_id: raw?.category_id ?? cat,
      name: { ru: name.ru.trim(), kk: name.kk.trim(), en: name.en.trim() },
      description: { ru: desc.ru.trim(), kk: desc.kk.trim(), en: desc.en.trim() },
      badge,
      ticket_name: ticket.trim(),
      ...(url !== undefined ? { photo: url } : {}),   // left out: save_product keeps the photo it has
      sizes: sizes.map((s) => ({ ...(s.id !== undefined ? { id: s.id } : {}), ml: s.ml.trim() ? +s.ml : null, price: parsePrice(s.price)! })),
      groups: Object.keys(groups).filter((g) => mods.includes(g)),
    }
    const ok = await run([{ fn: 'save_product', args: { p: input } }],
      raw ? `${input.name.ru}: сохранено` : `Новый напиток: ${input.name.ru}`,
      raw ? [{ fn: 'save_product', args: { p: productInput(raw) } }] : undefined,
      (e) => {
        const f = /^invalid_input: (\w+)$/.exec(e.message ?? '')?.[1]
        const [field, text] = (e.code === '22023' && f && SERVER[f]) || ['form', `Не сохранилось: ${errText(e)}`]
        if (field === 'name' || field === 'description') setLang('ru')
        setErrs({ [field]: text })
        return true
      })
    setBusy(false)
    if (!ok) return
    setSaved(true)
    closing.current = setTimeout(onClose, 700)   // long enough to read «Сохранено ✓»
  }

  // the drink as it is typed now, for the preview on the podium
  const typed: Product = {
    id: raw?.id ?? 'new', cat: (raw?.category_id ?? cat) as CatId, art: (raw?.art ?? { v: 'cup' }) as Product['art'], badge: badge ?? undefined, desc,
    name: { ...name, ru: name.ru.trim() || 'Название' }, sizes: sizes.map((s) => ({ ml: +s.ml || undefined, price: parsePrice(s.price) ?? 0 })),
  }
  const setL = (set: (f: (l: L) => L) => void, k: keyof L, v: string) => set((l) => ({ ...l, [k]: v }))
  const err = (k: string) => {
    const t = shown(k)
    return <p className="a-err" id={`${id}-${k}`} role="alert">{t}</p>
  }
  const inv = (k: string) => (shown(k) ? true : undefined)

  return (
    <>
      <div className="a-scrim" onClick={() => void close()} onDragOver={keep} onDrop={keep} />
      <aside ref={box} className="a-panel" role="dialog" aria-modal="true" aria-labelledby="a-panel-title" onDragOver={keep} onDrop={keep}>
        <div className="a-p-head">
          <div>
            <p className="a-p-kicker">{raw ? 'Напиток' : `Новый напиток · ${catName}`}</p>
            <h2 id="a-panel-title">{raw ? raw.name.ru : 'Добавить напиток'}</h2>
          </div>
          <button type="button" className="a-close" onClick={() => void close()} aria-label="Закрыть" autoFocus>×</button>
        </div>
        <div className="a-p-body">
          <div className="a-p-sec">
            <h3>Фото</h3>
            <PhotoField p={typed} stored={raw?.photo} photo={photo} onPhoto={setPhoto} step={step} onStep={setStep} busy={busy} db={db}
              err={shown('photo')} onErr={(t) => setErrs((e) => ({ ...e, photo: t }))} errId={`${id}-photo`} />
          </div>

          <div className="a-p-sec">
            <div className="a-p-row">
              <h3>Название и описание</h3>
              <div className="a-seg" role="group" aria-label="Язык">
                {LANGS.map(([k, t]) => <button key={k} type="button" aria-pressed={lang === k} onClick={() => setLang(k)}>{t}</button>)}
              </div>
            </div>
            <label className="a-field">
              <span>Название</span>
              <input value={name[lang]} maxLength={40} autoComplete="off" placeholder={lang === 'ru' ? '' : name.ru || 'Как по-русски'}
                aria-invalid={lang === 'ru' ? inv('name') : undefined} aria-describedby={`${id}-name`} onChange={(e) => setL(setName, lang, e.target.value)} />
            </label>
            {err('name')}
            <label className="a-field">
              <span>Описание</span>
              <textarea value={desc[lang]} maxLength={200} rows={3} placeholder={lang === 'ru' ? '' : 'Пусто: покажем русское'}
                aria-invalid={lang === 'ru' ? inv('description') : undefined} aria-describedby={`${id}-description`} onChange={(e) => setL(setDesc, lang, e.target.value)} />
            </label>
            {err('description')}
            {len(desc[lang]) > SEEN && <p className="a-hint">Гость увидит только начало: на экране напитка помещается около {SEEN} знаков, а здесь {len(desc[lang])}.</p>}
          </div>

          <div className="a-p-sec">
            <h3>Размеры и цены</h3>
            <ul className="a-sizes">
              {sizes.map((s, i) => {
                const bad = tried && !!sizeErr(s)
                const set = (patch: Partial<SizeRow>) => setSizes((xs) => xs.map((x) => (x.key === s.key ? { ...x, ...patch } : x)))
                return (
                  <li key={s.key}>
                    <label className="a-field a-ml">
                      <span>Объём</span>
                      <span className="a-unit">
                        <input inputMode="numeric" autoComplete="off" value={s.ml} aria-label={`Размер ${i + 1}, объём в мл`}
                          aria-invalid={bad || undefined} onChange={(e) => set({ ml: e.target.value })} />
                        <span aria-hidden="true">мл</span>
                      </span>
                    </label>
                    <label className="a-field a-price">
                      <span>Цена</span>
                      <span className="a-unit">
                        <input inputMode="numeric" autoComplete="off" value={s.price} aria-label={`Размер ${i + 1}, цена в тенге`}
                          aria-invalid={bad || undefined} aria-describedby={`${id}-sizes`} onChange={(e) => set({ price: e.target.value })} />
                        <span aria-hidden="true">₸</span>
                      </span>
                    </label>
                    {sizes.length > 1 && (
                      <button type="button" className="a-close a-size-x" aria-label={`Убрать размер ${i + 1}`}
                        onClick={() => setSizes((xs) => xs.filter((x) => x.key !== s.key))}>×</button>
                    )}
                  </li>
                )
              })}
            </ul>
            {err('sizes')}
            {sizes.length < 3 && (
              <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => setSizes((xs) => [...xs, sizeRow(undefined, null, null)])}>+ Размер</button>
            )}
            <p className="a-hint">Объём можно не указывать, если размер один. Старые заказы сохранят и убранный размер.</p>
          </div>

          {raw && drink && onDiscount && (
            <div className="a-p-sec">
              <h3>Скидка</h3>
              <div className="a-now-line">
                {drink.disc ? <><b>−{drink.disc.pct}%</b><StatusChip rule={drink.disc} now={now} /></> : <span className="a-sub">Скидки нет</span>}
                <button type="button" className="a-btn a-btn-outline a-btn-sm" onClick={() => void close(() => onDiscount(raw.id))}>{drink.disc ? 'Изменить скидку' : 'Сделать скидку'}</button>
              </div>
            </div>
          )}

          <div className="a-p-sec">
            <h3 id={`${id}-badge-h`}>Значок</h3>
            <div className="a-seg" role="group" aria-labelledby={`${id}-badge-h`}>
              {([[null, 'Нет'], ['hit', 'Хит'], ['season', 'Сезон']] as const).map(([v, t]) => (
                <button key={t} type="button" aria-pressed={badge === v} onClick={() => setBadge(v)}>{t}</button>
              ))}
            </div>
            {err('badge')}
          </div>

          <div className="a-p-sec">
            <h3 id={`${id}-mods-h`}>Добавки</h3>
            <div className="a-mods-pick" role="group" aria-labelledby={`${id}-mods-h`}>
              {Object.entries(groups).map(([g, x]) => (
                <label key={g} className="a-tick">
                  <input type="checkbox" checked={mods.includes(g)}
                    onChange={(e) => setMods((ms) => (e.target.checked ? [...ms, g] : ms.filter((m) => m !== g)))} />
                  {x.name.ru}
                </label>
              ))}
            </div>
            <p className="a-hint">Гость сможет выбрать добавки из отмеченных групп.</p>
            {err('groups')}
          </div>

          <div className="a-p-sec">
            <h3>Название для бариста</h3>
            <label className="a-field">
              <span className="sr-only">Название для бариста</span>
              <input value={ticket} maxLength={60} autoComplete="off" placeholder={defaultTicket(cat, name.ru.trim()) || 'Как в меню'}
                aria-invalid={inv('ticket')} aria-describedby={`${id}-ticket`} onChange={(e) => setTicket(e.target.value)} />
            </label>
            <p className="a-hint">Так напиток подписан на экране для бариста. Пусто: как в меню.</p>
            {err('ticket')}
          </div>
          {raw && <button type="button" className="a-btn a-btn-ghost a-btn-danger a-p-archive" disabled={busy} onClick={() => void archive(raw)}>Убрать напиток в архив</button>}
        </div>
        <div className="a-p-foot">
          <p className="a-err a-p-err" role="alert">{errs.form ?? ''}</p>
          <span className="a-grow" />
          <button type="button" className="a-btn a-btn-ghost a-cancel" disabled={busy} onClick={() => void close()}>Отмена</button>
          <button type="button" className="a-btn a-btn-primary" disabled={busy || step !== null || saved} onClick={save}>
            {saved ? 'Сохранено ✓' : busy ? 'Сохраняем…' : raw ? 'Сохранить' : 'Добавить'}
          </button>
        </div>
      </aside>
    </>
  )
}
