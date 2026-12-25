-- «Скидка на все напитки» (20261226000200_shop_discount.sql) on a throwaway database, one transaction rolled back:
--
--   1. nothing is discounted before the owner says so
--   2. every window of src/discount.vectors.json holds for a drink with no rule of its own
--   3. a drink's own discount and the shop's are never added up: the larger one holds
--   4. set_shop_discount validates, writes one admin_events row, and only for the admin; no direct writes
--   5. place_order: the discount of the moment the line was priced, whatever the time it arrives; add-ons at full price;
--      the report's columns and the day's summary say the same sums

begin;
\ir _helpers.psql

create temp table v as select :'discount_vectors'::jsonb as d;
grant select on v to public;
update public.settings set value = '1000' where key = 'max_orders_per_min';

-- 1. As it comes -----------------------------------------------------------------------------------

select pg_temp.act('testkiosk');
select pg_temp.eq((select value from public.settings where key = 'shop_discount'), 'null'::jsonb, 'the kiosk reads the row');
select pg_temp.eq((select max(public.discount_pct(id, now())) from public.products), 0, 'no discount before the owner sets one');

-- 2. Vectors ---------------------------------------------------------------------------------------

do $$
declare
  w jsonb;
  n int := 0;
begin
  for w in select jsonb_array_elements(d -> 'windows') from v loop
    perform pg_temp.act('admin');
    perform public.set_shop_discount(p_rule := w -> 'rule');
    perform pg_temp.act('testkiosk');
    perform pg_temp.eq(public.discount_pct(p_product := 'latte', p_at := (w ->> 'at')::timestamptz), (w ->> 'pct')::int, w ->> 'name');
    n := n + 1;
  end loop;
  perform pg_temp.eq(n > 0, true, 'windows read');
end;
$$;

-- 3. With a drink's own ------------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  a jsonb := '{"on": true, "mode": "always", "days": [], "from": 1200, "to": 300}';
begin
  perform public.set_shop_discount(p_rule := a || '{"pct": 20}');
  perform public.set_discount(p_product_ids := '{latte}', p_rule := a || '{"pct": 30}');
  perform public.set_discount(p_product_ids := '{raf}', p_rule := a || '{"pct": 15}');
  perform public.set_discount(p_product_ids := '{americano}', p_rule := a || '{"pct": 50, "on": false}');
  perform pg_temp.eq((select array_agg(public.discount_pct(x, now())) from unnest('{latte,raf,americano,cappuccino}'::text[]) as x),
                     '{30,20,20,20}'::int[], 'the larger one');
  perform public.set_shop_discount(p_rule := a || '{"pct": 20, "on": false}');
  perform pg_temp.eq((select array_agg(public.discount_pct(x, now())) from unnest('{latte,raf,americano,cappuccino}'::text[]) as x),
                     '{30,15,0,0}'::int[], 'the shop''s switched off');
  perform public.set_discount(p_product_ids := '{latte,raf,americano}', p_rule := null);
end;
$$;

-- 4. set_shop_discount ---------------------------------------------------------------------------------

do $$
declare
  a20 jsonb := '{"on": true, "pct": 20, "mode": "schedule", "days": [0, 1, 2, 3, 4, 5, 6], "from": 1200, "to": 300}';
  bad record;
  v_journal bigint;
begin
  for bad in select * from (values
      (a20 || '{"pct": 0}', 'pct'), (a20 || '{"pct": 91}', 'pct'), (a20 || '{"pct": 20.5}', 'pct'), (a20 || '{"on": null}', 'on'),
      (a20 || '{"mode": "often"}', 'mode'), (a20 || '{"days": []}', 'days'), (a20 || '{"to": 1200}', 'time'), (a20 || '{"to": 301}', 'time'),
      (a20 - 'from', 'time'), ('[1]'::jsonb, 'rule'), ('"20"'::jsonb, 'rule')
    ) as t(rule, what) loop
    perform pg_temp.refused(format('select public.set_shop_discount(p_rule := %L)', bad.rule), '22023', 'invalid_input: ' || bad.what,
                            'set_shop_discount ' || bad.rule::text);
  end loop;

  perform public.set_shop_discount(p_rule := null);
  v_journal := (select max(id) from public.admin_events);
  perform public.set_shop_discount(p_rule := a20 || '{"days": [6, 5, 4, 3, 2, 1, 0], "more": 1}');
  perform public.set_shop_discount(p_rule := a20);   -- the same again: not an event
  perform public.set_shop_discount(p_rule := null);
  perform pg_temp.act('owner');
  perform pg_temp.eq((select jsonb_agg(jsonb_build_array(actor, kind, ref, before, after) order by id) from public.admin_events where id > v_journal),
                     jsonb_build_array(jsonb_build_array(pg_temp.uid('admin'), 'discount', 'shop', null, a20),
                                       jsonb_build_array(pg_temp.uid('admin'), 'discount', 'shop', a20, null)), 'admin_events rows');
end;
$$;

select pg_temp.act('admin');
select pg_temp.refused('update public.settings set value = ''null'' where key = ''shop_discount''', '42501', null, 'direct write');
select pg_temp.act('testkiosk');
select pg_temp.refused('select public.set_shop_discount(p_rule := null)', '42501', 'forbidden', 'kiosk');
select pg_temp.act('barista');
select pg_temp.refused('select public.set_shop_discount(p_rule := null)', '42501', 'forbidden', 'barista');
select pg_temp.act('anon');
select pg_temp.refused('select public.set_shop_discount(p_rule := null)', '42501', 'permission denied for function set_shop_discount', 'anon');

-- 5. Orders --------------------------------------------------------------------------------------------

-- the window began an hour ago and goes on for an hour (built around now(), so the test does not depend on the time of day)
select pg_temp.act('admin');
do $$
declare
  v_l    timestamp := (now() at time zone 'UTC') + interval '5 hours';
  v_min  int := extract(hour from v_l)::int * 60 + extract(minute from v_l)::int;
  v_from int := greatest(v_min - 60, 0);
  l      jsonb := pg_temp.line('latte', 450, '{m-oat,s-caramel}');   -- 1390 → 1110 with 20 %, + oat 690 + caramel 150 at full price
  r      jsonb;
  v_late uuid;
begin
  if v_min < 1 or v_min > 1437 then   -- no room for a window on this side of midnight
    perform public.set_shop_discount(p_rule := '{"on": true, "pct": 20, "mode": "always", "days": [], "from": 1200, "to": 300}');
  else
    perform public.set_shop_discount(p_rule := jsonb_build_object('on', true, 'pct', 20, 'mode', 'schedule', 'days', '[0, 1, 2, 3, 4, 5, 6]'::jsonb,
                                                                  'from', v_from, 'to', least(v_min + 60, 1439)));
    -- priced before the window (19:58), sent within it (20:01): the full price the guest read holds, and is no mismatch
    perform pg_temp.act('testkiosk');
    r := pg_temp.place(jsonb_build_array(l || jsonb_build_object('priced_at', now() - make_interval(mins => v_min - v_from + 1))), 2230);
    perform pg_temp.eq((r ->> 'status', (r ->> 'total')::int, r ? 'mismatch'), ('ok'::text, 2230, false), 'priced before the window');
  end if;
  perform pg_temp.act('testkiosk');
  r := pg_temp.place(jsonb_build_array(l || jsonb_build_object('priced_at', now())), 1950);
  perform pg_temp.eq((r ->> 'status', (r ->> 'total')::int, r ? 'mismatch'), ('ok'::text, 1950, false), 'priced in the window');
  v_late := (r ->> 'id')::uuid;
  perform pg_temp.act('owner');
  perform pg_temp.eq((select (unit_price, base_price, discount_pct) from public.order_items where order_id = v_late), (1950, 1390, 20::smallint), 'stored item');
  perform pg_temp.eq(public.day_summary((select biz_day from public.orders where id = v_late)) like '%Скидки: −280 ₸, чашек: 1%', true, 'the day''s summary');
end;
$$;

\echo shop_discount.sql: all checks passed
rollback;
