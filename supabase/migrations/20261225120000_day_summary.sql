-- «Итоги дня» in Telegram, rewritten for the owner: the day's money first, trouble only when there is any.
--
-- New: the weekday, «Средний чек», the sum against the same weekday a week before, the three best-selling drinks, how
-- many cups the discounts went to, what ran out today and is still off, and what the unaccepted orders were worth.
-- Gone: every line that says 0. The trouble lines (unaccepted, not stored, price mismatches, kiosk errors) stand under
-- one «⚠️ На что обратить внимание» and only when the count is above 0.
--
-- The counting rules stay those of report() in src/adminMath.ts: cancelled orders are in no sum, discount, mismatch or
-- drink; an unaccepted or refused order counts once per id, less those stored since.
--
-- Backward compatibility: only the body of day_summary(date) changes. ops_tick sends whatever it returns and puts
-- « (уточнено)» at the end of its first line. CREATE OR REPLACE keeps its privileges (internal).

create or replace function public.day_summary(p_day date) returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from       timestamptz := p_day::timestamp at time zone 'UTC';   -- 05:00 Almaty
  v_to         timestamptz := v_from + interval '1 day';
  v_dow        int := extract(isodow from p_day)::int;
  v_count      int;
  v_sum        bigint;
  v_mismatch   int;
  v_cancelled  int;
  v_week_ago   bigint;
  v_pct        int;
  v_top        text;
  v_discount   bigint;
  v_cups       int;
  v_ran_out    text;
  v_missed     int;
  v_missed_sum bigint;
  v_unsaved    int;
  v_errors     int;
  v_lines      text[];
  v_trouble    text[] := '{}';
begin
  select count(*) filter (where status <> 'cancelled'), coalesce(sum(total) filter (where status <> 'cancelled'), 0),
         count(*) filter (where price_mismatch and status <> 'cancelled'), count(*) filter (where status = 'cancelled')
    into v_count, v_sum, v_mismatch, v_cancelled
    from public.orders where biz_day = p_day;
  -- the same weekday: a Friday against a Thursday says little about a coffee shop
  select coalesce(sum(total), 0) into v_week_ago
    from public.orders where biz_day = p_day - 7 and status <> 'cancelled';
  select string_agg(title || ' ' || cups, ', ' order by cups desc, title) into v_top from (
    select (array_agg(i.title order by i.id desc))[1] as title, sum(i.qty) as cups
      from public.order_items i join public.orders o on o.id = i.order_id
     where o.biz_day = p_day and o.status <> 'cancelled'
     group by i.product_id
     order by cups desc, title
     limit 3
  ) as t;
  select coalesce(sum((i.base_price - public.discounted(i.base_price, i.discount_pct)) * i.qty), 0), coalesce(sum(i.qty), 0)
    into v_discount, v_cups
    from public.order_items i join public.orders o on o.id = i.order_id
   where o.biz_day = p_day and o.status <> 'cancelled' and i.discount_pct > 0 and i.base_price is not null;
  -- put on the stop-list that day (admin: after = false; by PIN: after = {available: false}) and still on it. Not the
  -- whole stop-list: a drink taken off for the season would come every evening.
  select string_agg(n, ', ' order by g, s, i) into v_ran_out from (
    select name ->> 'ru', 1, sort, id, 'product:' || id from public.products where not available and not archived
    union all
    -- «Овсяное (молоко)»: an add-on's name alone does not say what to buy
    select m.name ->> 'ru' || ' (' || lower(g.name ->> 'ru') || ')', 2, m.sort, m.id, 'modifier:' || m.id
      from public.modifiers m join public.modifier_groups g on g.id = m.group_id
     where not m.available and not m.archived
  ) as x(n, g, s, i, ref)
   where exists (select 1 from public.admin_events e
                  where e.kind = 'available' and e.ref = x.ref and e.at >= v_from and e.at < v_to
                    and (e.after = 'false' or e.after -> 'available' = 'false'));
  -- detail.total: what the guest saw on the screen; the event comes from a device in a public place, so it is capped
  select count(*), coalesce(sum(total), 0) into v_missed, v_missed_sum from (
    select max(case when jsonb_typeof(e.detail -> 'total') = 'number'
                    then least(greatest((e.detail ->> 'total')::numeric, 0), 1000000) end)::bigint as total
      from public.kiosk_events e
     where e.kind = 'not_accepted' and e.at >= v_from and e.at < v_to
       and not exists (select 1 from public.orders o where o.id = e.order_id and o.biz_day = p_day)
     group by coalesce(e.order_id::text, 'event ' || e.id)
  ) as m;
  -- refused that day and not stored since (on any day: an order left in the outbox may still get through)
  select count(distinct e.order_id) into v_unsaved
    from public.kiosk_events e
   where e.kind = 'send_failed' and e.order_id is not null and e.at >= v_from and e.at < v_to
     and not exists (select 1 from public.orders o where o.id = e.order_id);
  select count(*) into v_errors from public.kiosk_events
   where kind = 'client_error' and at >= v_from and at < v_to;

  v_lines := array['📊 Итоги дня ' || to_char(p_day, 'DD.MM') || ', '
    || (array['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'])[v_dow]];
  if v_count = 0 then
    v_lines := v_lines || 'Заказов не было'::text;
  else
    v_lines := v_lines || format('Заказов: %s на %s', v_count, public.tenge_text(v_sum))
                       || format('Средний чек: %s', public.tenge_text(round(v_sum::numeric / v_count)::bigint));
    if v_week_ago > 0 then
      v_pct := round((v_sum - v_week_ago) * 100.0 / v_week_ago);
      v_lines := v_lines || format('%s%s%% к %s (%s)', case when v_pct > 0 then '+' when v_pct < 0 then '−' else '' end, abs(v_pct),
        (array['прошлому понедельнику', 'прошлому вторнику', 'прошлой среде', 'прошлому четвергу', 'прошлой пятнице',
               'прошлой субботе', 'прошлому воскресенью'])[v_dow], public.tenge_text(v_week_ago));
    end if;
    v_lines := v_lines || ('Топ: ' || v_top);
  end if;
  if v_discount > 0 then
    v_lines := v_lines || format('Скидки: −%s, чашек: %s', public.tenge_text(v_discount), v_cups);
  end if;
  if v_cancelled > 0 then
    v_lines := v_lines || format('Отменено: %s', v_cancelled);
  end if;
  if v_ran_out is not null then
    v_lines := v_lines || ('Закончилось сегодня: ' || v_ran_out);
  end if;

  if v_missed > 0 then
    v_trouble := v_trouble || (format('Не приняты на экране: %s', v_missed)
      || case when v_missed_sum > 0 then ' на ' || public.tenge_text(v_missed_sum) else '' end);
  end if;
  if v_unsaved > 0 then
    v_trouble := v_trouble || format('Не сохранены сервером: %s', v_unsaved);
  end if;
  if v_mismatch > 0 then
    v_trouble := v_trouble || format('Расхождения цены: %s', v_mismatch);
  end if;
  if v_errors > 0 then
    v_trouble := v_trouble || format('Ошибки киоска: %s', v_errors);
  end if;
  if cardinality(v_trouble) > 0 then
    v_lines := v_lines || ''::text || '⚠️ На что обратить внимание'::text || v_trouble;
  end if;
  return array_to_string(v_lines, E'\n');
end;
$$;
