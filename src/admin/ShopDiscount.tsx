// «Скидка на все напитки» at the top of «Меню»: what it is now, its switch, and the way to its editor (DiscountPanel.tsx).
import { useId } from 'react'
import type { Call } from '../adminMath'
import { describeRule, type Rule } from '../discount'
import { StatusChip } from './DiscountPanel'
import { Switch, type RunFn } from './ui'

export const setShop = (rule: Rule | null): Call => ({ fn: 'set_shop_discount', args: { p_rule: rule } })

/** can: the DB has the setting. */
export function ShopDiscount({ rule, can, now, busy, run, onOpen }: { rule: Rule | null; can: boolean; now: number; busy: boolean; run: RunFn; onOpen: () => void }) {
  const id = useId()
  const toggle = () => {
    const next = { ...rule!, on: !rule!.on }
    void run([setShop(next)], `Скидка на все напитки ${next.on ? 'включена' : 'выключена'} (${describeRule(next)})`, [setShop(rule)])
  }
  return (
    <section className="a-card a-shop" aria-labelledby={id}>
      <div>
        <h2 id={id}>Скидка на все напитки</h2>
        {!can ? <p className="a-sub">Появится после обновления базы.</p>
          : rule ? <p><StatusChip rule={rule} now={now} /><span className="a-disc-desc">{describeRule(rule)}</span></p>
            : <p className="a-sub">Сейчас её нет. Например, −20% каждый вечер с 20:00: время и процент выбираете вы.</p>}
      </div>
      {can && (
        <div className="a-shop-acts">
          {rule && <Switch on={rule.on} disabled={busy} onToggle={toggle} label={`Скидка на все напитки ${rule.on ? 'включена' : 'выключена'}`} />}
          <button type="button" className={`a-btn ${rule ? 'a-btn-outline' : 'a-btn-primary'}`} onClick={onOpen}>{rule ? 'Изменить' : 'Настроить'}</button>
        </div>
      )}
    </section>
  )
}
