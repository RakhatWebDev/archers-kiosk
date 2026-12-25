-- Cancel an order. A new file: applied migrations are never edited.
--
-- An order the barista accepted («Бариста: удерживайте») is stored and counted in «Отчёт» and «Итоги дня»; a guest who
-- changes their mind or does not pay must come off them. The barista cancels on the kiosk's staff screen (PIN,
-- staff_cancel_order, today's business day only: yesterday's numbers are the owner's), the owner in «Отчёт»
-- (cancel_order, any day). A mis-tap is put back the same way. The order keeps its row and items: status 'cancelled'
-- with cancel_reason (the schema's three: no_show, out_of_stock, mistake); a restore puts back the status it had before
-- (order_events). A changed composition is not built: the barista edits it in Quick Resto, cancels it here and the
-- guest orders again.
-- day_summary leaves cancelled orders out of the count, the sum, the discounts and the price mismatches, and says
-- «Отменено: N» when there are any. The «не приняты» / «не сохранены» counts still see them: they were accepted and
-- stored. shortcut: a cancel after the day's summary went out sends no «(уточнено)» (ops_tick compares all orders, as
-- summary_state stores them); the report shows the truth, upgrade ops_tick if the owner wants the correction in Telegram.
-- Journal: admin_events kind 'order', ref 'order:<id>', after {cancelled, reason, no, via: 'pin' from the kiosk}.
--
-- Backward compatibility: new functions only; day_summary keeps its signature. An old cached kiosk or admin has no
-- button for them; a kiosk of this build against a database without this migration gets PGRST202 → «Не сохранено».

-- The one writer of a cancel or a restore, for cancel_order and staff_cancel_order (which run as the owner).
-- p_via: 'admin' or 'pin' (the order_events note; 'pin' also limits it to today's business day).
create function public.write_cancel(p_id uuid, p_cancel boolean, p_reason text, p_via text) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_order public.orders;
  v_to    text;
begin
  if p_cancel is null then
    raise exception 'invalid_input: cancel' using errcode = '22023';
  end if;
  if p_cancel and (p_reason is null or p_reason not in ('no_show', 'out_of_stock', 'mistake')) then
    raise exception 'invalid_input: reason' using errcode = '22023';
  end if;
  select * into v_order from public.orders where id = p_id for update;
  if not found then
    raise exception 'invalid_input: order' using errcode = '22023';
  end if;
  if p_via = 'pin' and v_order.biz_day <> public.biz_day(now(), (select value::int from public.settings where key = 'day_cutoff_hour')) then
    raise exception 'invalid_input: day' using errcode = '22023';
  end if;
  -- a repeat (a second tap, a retry) changes and logs nothing
  if p_cancel = (v_order.status = 'cancelled') then
    return;
  end if;

  v_to := case when p_cancel then 'cancelled'
               else coalesce((select from_status from public.order_events
                               where order_id = p_id and to_status = 'cancelled' order by id desc limit 1), 'unpaid') end;
  update public.orders
     set status = v_to, status_at = now(), cancel_reason = case when p_cancel then p_reason end
   where id = p_id;
  insert into public.order_events (order_id, actor, from_status, to_status, note)
  values (p_id, auth.uid(), v_order.status, v_to, p_via);
  insert into public.admin_events (actor, kind, ref, after)
  values (auth.uid(), 'order', 'order:' || p_id, jsonb_strip_nulls(jsonb_build_object(
    'cancelled', p_cancel, 'reason', case when p_cancel then p_reason end, 'no', coalesce(v_order.kiosk_no, v_order.number),
    'via', case when p_via = 'pin' then 'pin' end)));
end;
$$;

-- «Отчёт»: the owner cancels or restores an order of any day.
create function public.cancel_order(p_id uuid, p_cancel boolean, p_reason text default null) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.write_cancel(p_id, p_cancel, p_reason, 'admin');
end;
$$;

-- The kiosk's staff screen: {status: 'ok' | 'pin' | 'pin_locked'}, as staff_set_available.
create function public.staff_cancel_order(p_pin text, p_id uuid, p_cancel boolean, p_reason text default null) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_status := public.staff_check(p_pin);
  if v_status <> 'ok' then
    return jsonb_build_object('status', v_status);
  end if;
  perform public.write_cancel(p_id, p_cancel, p_reason, 'pin');
  return jsonb_build_object('status', 'ok');
end;
$$;

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function public.write_cancel(uuid, boolean, text, text) from public, anon, authenticated;
revoke execute on function public.cancel_order(uuid, boolean, text), public.staff_cancel_order(text, uuid, boolean, text) from public, anon;
grant execute on function public.cancel_order(uuid, boolean, text), public.staff_cancel_order(text, uuid, boolean, text) to authenticated;

alter table public.admin_events drop constraint admin_events_kind_check,
  add constraint admin_events_kind_check check (kind in ('price', 'available', 'pause', 'discount', 'product',
                                                         'modifier', 'group', 'hours', 'pin', 'telegram', 'healthcheck',
                                                         'order'));

-- day_summary: the body of 20261209000300_quality.sql without cancelled orders in the count, sum, discounts and
-- mismatches, plus «Отменено: N» after «Заказов» when N > 0. CREATE OR REPLACE keeps its privileges (internal).
create or replace function public.day_summary(p_day date) returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from      timestamptz := p_day::timestamp at time zone 'UTC';   -- 05:00 Almaty
  v_count     int;
  v_sum       bigint;
  v_mismatch  int;
  v_cancelled int;
  v_discount  bigint;
  v_missed    int;
  v_unsaved   int;
  v_errors    int;
begin
  select count(*) filter (where status <> 'cancelled'), coalesce(sum(total) filter (where status <> 'cancelled'), 0),
         count(*) filter (where price_mismatch and status <> 'cancelled'), count(*) filter (where status = 'cancelled')
    into v_count, v_sum, v_mismatch, v_cancelled
    from public.orders where biz_day = p_day;
  select coalesce(sum((i.base_price - public.discounted(i.base_price, i.discount_pct)) * i.qty), 0) into v_discount
    from public.order_items i join public.orders o on o.id = i.order_id
   where o.biz_day = p_day and o.status <> 'cancelled' and i.discount_pct > 0 and i.base_price is not null;
  select count(distinct e.order_id) filter (where e.order_id is not null
           and not exists (select 1 from public.orders o where o.id = e.order_id and o.biz_day = p_day))
         + count(*) filter (where e.order_id is null)
    into v_missed
    from public.kiosk_events e
   where e.kind = 'not_accepted' and e.at >= v_from and e.at < v_from + interval '1 day';
  -- refused that day and not stored since (on any day: an order left in the outbox may still get through)
  select count(distinct e.order_id) into v_unsaved
    from public.kiosk_events e
   where e.kind = 'send_failed' and e.order_id is not null and e.at >= v_from and e.at < v_from + interval '1 day'
     and not exists (select 1 from public.orders o where o.id = e.order_id);
  select count(*) into v_errors from public.kiosk_events
   where kind = 'client_error' and at >= v_from and at < v_from + interval '1 day';

  return format(E'📊 Итоги дня %s\nЗаказов: %s на %s%s\nСкидки: %s\nРасхождения цен: %s\nНе приняты на экране: %s%s\nОшибки киоска: %s',
                to_char(p_day, 'DD.MM'), v_count, public.tenge_text(v_sum),
                case when v_cancelled > 0 then E'\nОтменено: ' || v_cancelled else '' end,
                public.tenge_text(v_discount), v_mismatch,
                v_missed, case when v_unsaved > 0 then E'\nНе сохранены сервером: ' || v_unsaved else '' end, v_errors);
end;
$$;
