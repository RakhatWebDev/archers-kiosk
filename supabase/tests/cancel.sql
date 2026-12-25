-- Migration 20261210000100_cancel_order.sql on a throwaway database, one transaction rolled back:
--
--   1. the admin cancels (status, reason, status_at, order_events, the journal) and restores (the status from before,
--      no reason); a repeat changes and logs nothing; another day is the admin's too
--   2. the kiosk with the PIN: a wrong PIN changes nothing, the right one cancels and restores today's order, another
--      business day is refused; the journal says via pin
--   3. refused: a bad or missing reason, a null p_cancel, an unknown order; anon, barista, the kiosk on cancel_order,
--      the admin on staff_cancel_order; write_cancel is internal
--   4. day_summary leaves a cancelled order out of the count, the sum and the mismatches and says «Отменено: 1»

begin;
\ir _helpers.psql

update public.settings set value = '1000' where key = 'max_orders_per_min';

create temp table r (k text primary key, v jsonb);
grant all on r to public;

create function pg_temp.latte(p_id uuid, p_no int) returns jsonb
language sql
as $$ select pg_temp.place(jsonb_build_array(pg_temp.line('latte', 450)),
                           (select price from public.product_sizes where id = pg_temp.size_id('latte', 450)), p_id, p_no) $$;

-- security definer: reads the order whoever acts
create function pg_temp.state(p_id uuid) returns jsonb
language sql
stable
security definer
as $$ select jsonb_build_object('status', status, 'reason', cancel_reason) from public.orders where id = p_id $$;

create function pg_temp.journal(p_since bigint) returns jsonb
language sql
stable
security definer
as $$ select coalesce(jsonb_agg(jsonb_build_array(actor, ref, after) order by id), '[]')
        from public.admin_events where id > p_since and kind = 'order' $$;

-- the kiosk reads no journal (RLS): where a block's entries start, whoever acts
create function pg_temp.last_event() returns bigint
language sql
stable
security definer
as $$ select coalesce(max(id), 0) from public.admin_events $$;

-- today's business day holds only this file's orders: A, B (today), Y (yesterday)
do $$
declare
  v_day date := public.biz_day(now(), 5);
begin
  delete from public.orders where biz_day in (v_day, v_day - 1);
  insert into r values ('day', to_jsonb(v_day)), ('a', to_jsonb(gen_random_uuid())), ('b', to_jsonb(gen_random_uuid())),
                       ('y', to_jsonb(gen_random_uuid()));
  insert into public.orders (id, biz_day, number, here, total, accepted_at)
  values ((select (v #>> '{}')::uuid from r where k = 'y'), v_day - 1, 9001, true, 500, now() - interval '1 day');
end;
$$;

create function pg_temp.id(p_k text) returns uuid
language sql
stable
as $$ select (v #>> '{}')::uuid from r where k = p_k $$;

select pg_temp.act('testkiosk');
select pg_temp.eq(pg_temp.latte(pg_temp.id('a'), 7) ->> 'status', 'ok', 'A placed');
select pg_temp.eq(pg_temp.latte(pg_temp.id('b'), null) ->> 'status', 'ok', 'B placed');

-- the PIN the kiosk sends
select pg_temp.act('admin');
select public.set_staff_pin(p_pin := '4321',
  p_local := '{"salt": "ZGItY2hlY2stc2FsdA==", "iterations": 210000, "hash": "ZGItY2hlY2staGFzaC1ub3QtcmVhbA=="}');

-- 1. The admin ------------------------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  v_since bigint := pg_temp.last_event();
  v_a     uuid := pg_temp.id('a');
  v_b     uuid := pg_temp.id('b');
  v_y     uuid := pg_temp.id('y');
  v_n     bigint;
begin
  perform public.cancel_order(v_a, true, 'no_show');
  perform pg_temp.eq(pg_temp.state(v_a), '{"status": "cancelled", "reason": "no_show"}'::jsonb, 'admin cancels');
  -- a repeat (another reason too) changes and logs nothing
  v_n := pg_temp.last_event();
  perform public.cancel_order(v_a, true, 'mistake');
  perform pg_temp.eq(pg_temp.state(v_a), '{"status": "cancelled", "reason": "no_show"}'::jsonb, 'repeat cancel: kept');
  perform pg_temp.eq(pg_temp.last_event(), v_n, 'repeat cancel: no journal');
  perform public.cancel_order(v_a, false);
  perform pg_temp.eq(pg_temp.state(v_a), '{"status": "unpaid", "reason": null}'::jsonb, 'admin restores');
  perform public.cancel_order(v_a, false);   -- not cancelled: nothing

  -- a restore puts back the status from before the cancel
  perform pg_temp.act('owner');
  update public.orders set status = 'ready' where id = v_b;
  perform pg_temp.act('admin');
  perform public.cancel_order(p_id := v_b, p_cancel := true, p_reason := 'out_of_stock');
  perform public.cancel_order(p_id := v_b, p_cancel := false);
  perform pg_temp.eq(pg_temp.state(v_b) ->> 'status', 'ready', 'restore: the status before');

  -- any business day is the admin's
  perform public.cancel_order(v_y, true, 'mistake');
  perform pg_temp.eq(pg_temp.state(v_y) ->> 'status', 'cancelled', 'admin: yesterday');
  perform public.cancel_order(v_y, false);

  perform pg_temp.eq(pg_temp.journal(v_since), jsonb_build_array(
    jsonb_build_array(pg_temp.uid('admin'), 'order:' || v_a, '{"cancelled": true, "reason": "no_show", "no": 7}'::jsonb),
    jsonb_build_array(pg_temp.uid('admin'), 'order:' || v_a, '{"cancelled": false, "no": 7}'::jsonb),
    jsonb_build_array(pg_temp.uid('admin'), 'order:' || v_b, jsonb_build_object('cancelled', true, 'reason', 'out_of_stock',
      'no', (select number from public.orders where id = v_b))),
    jsonb_build_array(pg_temp.uid('admin'), 'order:' || v_b, jsonb_build_object('cancelled', false, 'no', (select number from public.orders where id = v_b))),
    jsonb_build_array(pg_temp.uid('admin'), 'order:' || v_y, '{"cancelled": true, "reason": "mistake", "no": 9001}'::jsonb),
    jsonb_build_array(pg_temp.uid('admin'), 'order:' || v_y, '{"cancelled": false, "no": 9001}'::jsonb)), 'admin journal');
end;
$$;

select pg_temp.act('owner');
do $$
begin
  perform pg_temp.eq((select jsonb_agg(jsonb_build_array(from_status, to_status, note, actor = pg_temp.uid('admin')) order by id)
                        from public.order_events where order_id = pg_temp.id('b')),
                     '[["ready", "cancelled", "admin", true], ["cancelled", "ready", "admin", true]]'::jsonb, 'order_events');
  perform pg_temp.eq((select status_at from public.orders where id = pg_temp.id('b')), now(), 'status_at');
end;
$$;

-- 2. The kiosk's staff screen ------------------------------------------------------------------------------

select pg_temp.act('testkiosk');
do $$
declare
  v_since bigint := pg_temp.last_event();
  v_a     uuid := pg_temp.id('a');
begin
  perform pg_temp.eq(public.staff_cancel_order('0000', v_a, true, 'no_show'), '{"status": "pin"}'::jsonb, 'wrong pin');
  perform pg_temp.eq(pg_temp.state(v_a) ->> 'status', 'unpaid', 'a wrong pin changes nothing');
  perform pg_temp.eq(public.staff_cancel_order('4321', v_a, true, 'no_show'), '{"status": "ok"}'::jsonb, 'right pin');
  perform pg_temp.eq(pg_temp.state(v_a), '{"status": "cancelled", "reason": "no_show"}'::jsonb, 'cancelled by pin');
  perform pg_temp.eq(public.staff_cancel_order(p_pin := '4321', p_id := v_a, p_cancel := false), '{"status": "ok"}'::jsonb, 'restore by pin');
  perform pg_temp.eq(pg_temp.state(v_a) ->> 'status', 'unpaid', 'restored by pin');
  -- yesterday's numbers are the owner's
  perform pg_temp.refused(format('select public.staff_cancel_order(''4321'', %L, true, ''mistake'')', pg_temp.id('y')),
                          '22023', 'invalid_input: day', 'kiosk: another day');
  perform pg_temp.eq(pg_temp.state(pg_temp.id('y')) ->> 'status', 'unpaid', 'another day: unchanged');
  perform pg_temp.eq(pg_temp.journal(v_since), jsonb_build_array(
    jsonb_build_array(pg_temp.uid('testkiosk'), 'order:' || v_a, '{"cancelled": true, "reason": "no_show", "no": 7, "via": "pin"}'::jsonb),
    jsonb_build_array(pg_temp.uid('testkiosk'), 'order:' || v_a, '{"cancelled": false, "no": 7, "via": "pin"}'::jsonb)), 'kiosk journal');
end;
$$;

-- 3. Refused -------------------------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  v_a text := pg_temp.id('a')::text;
begin
  perform pg_temp.refused(format('select public.cancel_order(%L, true, ''lost'')', v_a), '22023', 'invalid_input: reason', 'bad reason');
  perform pg_temp.refused(format('select public.cancel_order(%L, true)', v_a), '22023', 'invalid_input: reason', 'no reason');
  perform pg_temp.refused(format('select public.cancel_order(%L, null, ''no_show'')', v_a), '22023', 'invalid_input: cancel', 'null cancel');
  perform pg_temp.refused(format('select public.cancel_order(%L, true, ''no_show'')', gen_random_uuid()), '22023', 'invalid_input: order', 'unknown order');
  perform pg_temp.refused(format('select public.staff_cancel_order(''4321'', %L, true, ''no_show'')', v_a), '42501', 'forbidden', 'admin staff_cancel_order');
  perform pg_temp.eq(pg_temp.state(v_a::uuid) ->> 'status', 'unpaid', 'refusals change nothing');
end;
$$;

select pg_temp.act('testkiosk');
select pg_temp.refused(format('select public.staff_cancel_order(''4321'', %L, true, ''lost'')', pg_temp.id('a')), '22023', 'invalid_input: reason', 'kiosk bad reason');
select pg_temp.refused(format('select public.cancel_order(%L, true, ''no_show'')', pg_temp.id('a')), '42501', 'forbidden', 'kiosk cancel_order');
select pg_temp.act('barista');
select pg_temp.refused(format('select public.cancel_order(%L, true, ''no_show'')', pg_temp.id('a')), '42501', 'forbidden', 'barista cancel_order');
select pg_temp.refused(format('select public.staff_cancel_order(''4321'', %L, true, ''no_show'')', pg_temp.id('a')), '42501', 'forbidden', 'barista staff_cancel_order');
select pg_temp.act('anon');
select pg_temp.refused(format('select public.cancel_order(%L, true, ''no_show'')', pg_temp.id('a')), '42501',
                       'permission denied for function cancel_order', 'anon cancel_order');
select pg_temp.refused(format('select public.staff_cancel_order(''4321'', %L, true, ''no_show'')', pg_temp.id('a')), '42501',
                       'permission denied for function staff_cancel_order', 'anon staff_cancel_order');

select pg_temp.act('owner');
do $$
begin
  perform pg_temp.eq(has_function_privilege('authenticated', 'public.write_cancel(uuid, boolean, text, text)', 'execute'), false, 'write_cancel internal');
  perform pg_temp.eq(has_function_privilege('anon', 'public.write_cancel(uuid, boolean, text, text)', 'execute'), false, 'write_cancel anon');
end;
$$;

-- 4. day_summary -----------------------------------------------------------------------------------------

do $$
declare
  v_day   date := (select (v #>> '{}')::date from r where k = 'day');
  v_price int := (select price from public.product_sizes where id = pg_temp.size_id('latte', 450));
  v_lines text[];
begin
  update public.orders set price_mismatch = true where id = pg_temp.id('a');
  v_lines := string_to_array(public.day_summary(v_day), E'\n');
  perform pg_temp.eq(v_lines[2], 'Заказов: 2 на ' || public.tenge_text(2 * v_price), 'both counted');
  perform pg_temp.eq('Расхождения цены: 1' = any (v_lines), true, 'mismatch counted');
  perform pg_temp.eq(public.day_summary(v_day) like '%Отменено%', false, 'none cancelled: no line');

  perform pg_temp.act('admin');
  perform public.cancel_order(pg_temp.id('a'), true, 'no_show');
  perform pg_temp.act('owner');
  v_lines := string_to_array(public.day_summary(v_day), E'\n');
  perform pg_temp.eq(v_lines[2], 'Заказов: 1 на ' || public.tenge_text(v_price), 'cancelled left out');
  perform pg_temp.eq('Отменено: 1' = any (v_lines), true, 'cancelled said');
  perform pg_temp.eq(public.day_summary(v_day) like '%Расхождения%', false, 'its mismatch left out');
end;
$$;

\echo cancel.sql: all checks passed
rollback;
