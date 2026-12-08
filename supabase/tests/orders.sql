-- place_order on a throwaway database (scripts/sql-test.ts: stubs, every migration, then this file; one transaction,
-- rolled back). The writing checks db:check -- --write runs against the live database, without touching it:
--
--   1. biz_day switches at 05:00 Almaty
--   2. an order is stored with its number, items, titles and add-ons; numbers follow one another
--   3. idempotency: the same id returns the first order; price_changed stores nothing and the resend goes through
--   4. bad lines refused with 22023 and nothing stored; only the kiosk role places orders
--   5. accepted orders are kept while paused, stop-listed, archived, or after their add-ons changed (noted as events)
--   6. kiosk_no
--   7. the rate limit, one call after another (overlapping calls: concurrency.sql)

begin;
\ir _helpers.psql

-- latte 450 ml + oat milk + caramel
create function pg_temp.latte() returns jsonb
language sql
stable
as $$ select pg_temp.line('latte', 450, '{m-oat,s-caramel}') $$;

-- the per-minute limit is lifted until section 7
update public.settings set value = '1000' where key = 'max_orders_per_min';

-- 1. biz_day ---------------------------------------------------------------------------------------

select pg_temp.act('testkiosk');
do $$
begin
  perform pg_temp.eq(public.biz_day('2026-12-01T04:59:00+05:00', 5), '2026-11-30'::date, '04:59');
  perform pg_temp.eq(public.biz_day('2026-12-01T05:00:00+05:00', 5), '2026-12-01'::date, '05:00');
end;
$$;

-- 2. An order ---------------------------------------------------------------------------------------

create temp table r (k text primary key, v jsonb);
grant all on r to public;

do $$
declare
  v jsonb := pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230);
begin
  perform pg_temp.eq((v ->> 'status', (v ->> 'total')::int), ('ok'::text, 2230), 'status, total');
  perform pg_temp.eq((v ->> 'number')::int >= 1, true, 'number');
  perform pg_temp.eq(v ->> 'biz_day', public.biz_day(now(), 5)::text, 'biz_day');
  insert into r values ('first', v);
end;
$$;

-- the barista reads it
select pg_temp.act('barista');
do $$
declare
  v_id uuid := (select (v ->> 'id')::uuid from r where k = 'first');
begin
  perform pg_temp.eq((select status from public.orders where id = v_id), 'unpaid', 'status');
  perform pg_temp.eq((select count(*) from public.order_items where order_id = v_id), 1::bigint, 'items');
  perform pg_temp.eq((select (title, size_ml, qty, unit_price) from public.order_items where order_id = v_id),
                     ((select ticket_name from public.products where id = 'latte'), 450, 1, 2230), 'item');
  perform pg_temp.eq((select array(select m ->> 'id' from jsonb_array_elements(mods) m) from public.order_items where order_id = v_id),
                     array['m-oat', 's-caramel'], 'mods');
end;
$$;

-- five more orders take the next five numbers
select pg_temp.act('testkiosk');
do $$
declare
  v_first int := (select (v ->> 'number')::int from r where k = 'first');
  v_nums  int[] := '{}';
begin
  for i in 1..5 loop
    v_nums := v_nums || (pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230) ->> 'number')::int;
  end loop;
  perform pg_temp.eq(v_nums, array[v_first + 1, v_first + 2, v_first + 3, v_first + 4, v_first + 5], 'consecutive numbers');
end;
$$;

-- 3. Idempotency and price_changed -------------------------------------------------------------------

do $$
declare
  v_id    uuid := gen_random_uuid();
  v_first jsonb := pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230, v_id);
  v_again jsonb := pg_temp.place(jsonb_build_array(pg_temp.line('latte', 350)), 1290, v_id);
begin
  perform pg_temp.eq((v_again ->> 'status', v_again -> 'number', (v_again ->> 'total')::int),
                     ('ok'::text, v_first -> 'number', 2230), 'retry returns the first order');
  perform pg_temp.eq(pg_temp.stored(v_id), array[1, 1], 'stored rows after retry');
end;
$$;

do $$
declare
  v_id      uuid := gen_random_uuid();
  v_changed jsonb := pg_temp.place(jsonb_build_array(pg_temp.latte()), 2229, v_id);
  v_ok      jsonb;
begin
  perform pg_temp.eq(v_changed, '{"status": "price_changed", "total": 2230, "lines": [{"index": 0, "unit_price": 2230}]}'::jsonb,
                     'price_changed');
  perform pg_temp.eq(pg_temp.stored(v_id), array[0, 0], 'stored rows after price_changed');
  v_ok := pg_temp.place(jsonb_build_array(pg_temp.latte()), (v_changed ->> 'total')::int, v_id);
  perform pg_temp.eq((v_ok ->> 'status', (v_ok ->> 'total')::int), ('ok'::text, 2230), 'resend');
end;
$$;

-- 4. Refusals ---------------------------------------------------------------------------------------

create function pg_temp.invalid(p_line jsonb, p_what text) returns void
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  perform pg_temp.refused(format('select pg_temp.place(%L, 0, %L)', jsonb_build_array(p_line), v_id),
                          '22023', 'invalid_input: ' || p_what, p_what || ': ' || p_line);
  perform pg_temp.eq(pg_temp.stored(v_id), array[0, 0], p_what || ': stored rows');
end;
$$;

do $$
begin
  perform pg_temp.invalid(pg_temp.latte() || '{"qty": 0}', 'qty');
  perform pg_temp.invalid(pg_temp.latte() || jsonb_build_object('size_id', pg_temp.size_id('tea-kazakh', 350)), 'size');
  perform pg_temp.invalid(pg_temp.line('latte', 450, '{no-such}'), 'modifier');
  perform pg_temp.invalid(pg_temp.line('latte', 450, '{s-caramel,s-caramel}'), 'modifier');
end;
$$;

select pg_temp.act('barista');
select pg_temp.refused(format('select pg_temp.place(%L, 2230)', jsonb_build_array(pg_temp.latte())),
                       '42501', 'forbidden', 'barista place_order');
select pg_temp.act('admin');
select pg_temp.refused(format('select pg_temp.place(%L, 2230)', jsonb_build_array(pg_temp.latte())),
                       '42501', 'forbidden', 'admin place_order');
-- the privilege itself: without the revoke, anon would reach the body and get 'forbidden'
select pg_temp.act('anon');
select pg_temp.refused(format('select public.place_order(%L, %L, null, true, null, 2230)', gen_random_uuid(),
                              jsonb_build_array(pg_temp.latte())),
                       '42501', 'permission denied for function place_order', 'anon place_order');

-- 5. Kept orders ------------------------------------------------------------------------------------

-- stored, with one 'unavailable' event (kept) naming the off drinks and add-ons, or none
create function pg_temp.kept(p_lines jsonb, p_total int, p_products text[], p_mods text[], p_label text) returns void
language plpgsql
as $$
declare
  v jsonb := pg_temp.place(p_lines, p_total);
  v_events jsonb;
begin
  perform pg_temp.eq((v ->> 'status', (v ->> 'total')::int), ('ok'::text, p_total), p_label || ': order');
  perform pg_temp.eq(pg_temp.stored((v ->> 'id')::uuid), array[1, 1], p_label || ': stored rows');
  perform pg_temp.act('owner');
  v_events := (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'detail', detail, 'user', kiosk_user)), '[]')
                 from public.kiosk_events where order_id = (v ->> 'id')::uuid);
  perform pg_temp.eq(v_events, case when p_products is null then '[]'::jsonb
    else jsonb_build_array(jsonb_build_object('kind', 'unavailable', 'user', pg_temp.uid('testkiosk'), 'detail',
      jsonb_build_object('kept', true, 'product_ids', to_jsonb(p_products), 'modifier_ids', to_jsonb(p_mods)))) end,
    p_label || ': kiosk events');
  perform pg_temp.act('testkiosk');
end;
$$;

-- paused: stored, nothing to note
select pg_temp.act('owner');
update public.settings set value = 'true' where key = 'kiosk_paused';
select pg_temp.act('testkiosk');
select pg_temp.kept(jsonb_build_array(pg_temp.latte()), 2230, null, null, 'paused');
select pg_temp.act('owner');
update public.settings set value = 'false' where key = 'kiosk_paused';

-- stop-listed by the admin
select pg_temp.act('admin');
select public.set_available('product', 'red-arrow', false);
select pg_temp.act('testkiosk');
select pg_temp.kept(jsonb_build_array(pg_temp.line('red-arrow', 450)), 1390, '{red-arrow}', '{}', 'stop-listed');

-- a drink archived in the admin
select pg_temp.act('admin');
do $$
declare
  v_id text := public.save_product(pg_temp.test_drink());
begin
  perform public.set_archived('product', v_id, true);
  insert into r values ('archived', to_jsonb(v_id));
end;
$$;
select pg_temp.act('testkiosk');
select pg_temp.kept(jsonb_build_array(pg_temp.line(v #>> '{}', 350)), 900, array[v #>> '{}'], '{}', 'archived')
  from r where k = 'archived';

-- an archived size of a live drink counts as its drink
select pg_temp.act('owner');
update public.product_sizes set archived = true where id = pg_temp.size_id('americano', 450);
select pg_temp.act('testkiosk');
select pg_temp.kept(jsonb_build_array(pg_temp.line('americano', 450)), 1290, '{americano}', '{}', 'archived size');

-- the menu changed after the kiosk read it: an add-on outside the drink's groups, more add-ons than the group allows
select pg_temp.kept(jsonb_build_array(pg_temp.line('tea-kazakh', 350, '{m-oat}')), 990 + 690, '{}', '{m-oat}', 'add-on of no group');
select pg_temp.kept(jsonb_build_array(pg_temp.line('latte', 450, '{s-vanilla,s-caramel,s-hazel}')), 1390 + 3 * 150, '{}',
                    '{s-caramel,s-hazel,s-vanilla}', 'over the group max');
-- the owner lowers «Дополнительно» to 1 while the guest has two in the cart
select pg_temp.act('admin');
select public.set_group_max('extra', 1);
select pg_temp.act('testkiosk');
select pg_temp.kept(jsonb_build_array(pg_temp.line('americano', 350, '{e-milk,e-lemon}')), 1190 + 2 * 200, '{}',
                    '{e-lemon,e-milk}', 'group max lowered');

-- 6. kiosk_no -----------------------------------------------------------------------------------------

do $$
declare
  v_7    jsonb := pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230, gen_random_uuid(), 7);
  v_0    jsonb := pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230, gen_random_uuid(), 0);
  v_big  jsonb := pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230, gen_random_uuid(), 10000);
begin
  perform pg_temp.act('owner');
  perform pg_temp.eq((select kiosk_no from public.orders where id = (v_7 ->> 'id')::uuid), 7, 'kiosk_no 7');
  -- out of range: stored without the number, never refused
  perform pg_temp.eq((select kiosk_no from public.orders where id = (v_0 ->> 'id')::uuid), null::int, 'kiosk_no 0');
  perform pg_temp.eq((select kiosk_no from public.orders where id = (v_big ->> 'id')::uuid), null::int, 'kiosk_no 10000');
  perform pg_temp.act('testkiosk');
end;
$$;

-- 7. Rate limit ---------------------------------------------------------------------------------------

-- The real limit for the kiosk account, which has placed nothing yet; the test kiosk's orders do not count.
select pg_temp.act('owner');
update public.settings set value = '6' where key = 'max_orders_per_min';
select pg_temp.act('kiosk');
do $$
declare
  v_first   jsonb;
  v_limited uuid := gen_random_uuid();
begin
  v_first := pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230);
  for i in 2..6 loop
    perform pg_temp.eq(pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230) ->> 'status', 'ok', 'order ' || i);
  end loop;
  perform pg_temp.eq(pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230, v_limited), '{"status": "rate_limited"}'::jsonb, 'order 7');
  perform pg_temp.eq(pg_temp.stored(v_limited), array[0, 0], 'stored rows when limited');
  -- a kiosk retrying an accepted order still gets it back
  perform pg_temp.eq(pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230, (v_first ->> 'id')::uuid), v_first, 'retry while limited');
end;
$$;

-- a minute later the allowance is back
select pg_temp.act('owner');
update public.orders set created_at = now() - interval '61 seconds' where kiosk_user = pg_temp.uid('kiosk');
select pg_temp.act('kiosk');
select pg_temp.eq(pg_temp.place(jsonb_build_array(pg_temp.latte()), 2230) ->> 'status', 'ok', 'after a minute');

\echo orders.sql: all checks passed
rollback;
