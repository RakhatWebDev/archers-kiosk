-- Discounts (20261208000000_discounts.sql) on a throwaway database, one transaction rolled back:
--
--   1. discounted(), biz_day() and discount_pct() against src/discount.vectors.json (the TS tests' vectors),
--      fed in by scripts/sql-test.ts as the psql variable discount_vectors
--   2. set_discount validates, writes one admin_events row, and only for the admin; no direct writes
--   3. place_order: lines without priced_at (an old kiosk) pay full price, priced_at lines the discount of their
--      moment; a new kiosk's mismatch is stored at its total with price_mismatch and a kiosk event
--   4. the kiosk logs not_accepted; an unknown kind is refused

begin;
\ir _helpers.psql

create temp table v as select :'discount_vectors'::jsonb as d;
grant select on v to public;

update public.settings set value = '1000' where key = 'max_orders_per_min';

-- 1. Vectors ---------------------------------------------------------------------------------------

select pg_temp.act('testkiosk');
do $$
declare
  x jsonb;
  n int := 0;
begin
  for x in select jsonb_array_elements(d -> 'discounted') from v loop
    perform pg_temp.eq(public.discounted(p_price := (x ->> 0)::int, p_pct := (x ->> 1)::int), (x ->> 2)::int,
                       format('discounted(%s, %s)', x ->> 0, x ->> 1));
    n := n + 1;
  end loop;
  for x in select jsonb_array_elements(d -> 'bizDay') from v loop
    perform pg_temp.eq(public.biz_day(ts := (x ->> 'at')::timestamptz, cutoff_hour := 5), (x ->> 'day')::date,
                       format('biz_day(%s)', x ->> 'at'));
    n := n + 1;
  end loop;
  perform pg_temp.eq(n > 0, true, 'vectors read');
end;
$$;

-- every window: the rule set on latte by the admin, read back by the kiosk
do $$
declare
  w jsonb;
  n int := 0;
begin
  for w in select jsonb_array_elements(d -> 'windows') from v loop
    perform pg_temp.act('admin');
    perform public.set_discount(p_product_ids := '{latte}', p_rule := nullif(w -> 'rule', 'null'));
    perform pg_temp.act('testkiosk');
    perform pg_temp.eq(public.discount_pct(p_product := 'latte', p_at := (w ->> 'at')::timestamptz), (w ->> 'pct')::int,
                       w ->> 'name');
    n := n + 1;
  end loop;
  perform pg_temp.eq(n > 0, true, 'windows read');
end;
$$;

-- 2. set_discount ------------------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  a20 jsonb := '{"on": true, "pct": 20, "mode": "always", "days": [], "from": 1200, "to": 1320}';
  s1  jsonb := a20 || '{"mode": "schedule", "days": [1]}';
  bad record;
  v_journal bigint;
begin
  for bad in select * from (values
      (a20 || '{"pct": 0}', 'pct'), (a20 || '{"pct": 91}', 'pct'), (a20 || '{"pct": "20"}', 'pct'), (a20 || '{"pct": 20.5}', 'pct'),
      (a20 || '{"on": "yes"}', 'on'), (a20 || '{"mode": "often"}', 'mode'),
      (a20 || '{"mode": "schedule", "days": []}', 'days'), (a20 || '{"mode": "schedule", "days": [1, 1]}', 'days'),
      (a20 || '{"mode": "schedule", "days": [7]}', 'days'), (s1 || '{"from": 1200, "to": 1200}', 'time'),
      (s1 || '{"from": 1320, "to": 301}', 'time'), (a20 || '{"from": "20:00"}', 'time'), ('[1]'::jsonb, 'rule')
    ) as t(rule, what) loop
    perform pg_temp.refused(format('select public.set_discount(p_product_ids := %L, p_rule := %L)', '{latte}', bad.rule),
                            '22023', 'invalid_input: ' || bad.what, 'set_discount ' || bad.rule::text);
  end loop;
  perform pg_temp.refused('select public.set_discount(p_product_ids := ''{latte,no-such-drink}'', p_rule := null)',
                          '22023', 'invalid_input: product_ids', 'unknown drink');
  perform pg_temp.refused('select public.set_discount(p_product_ids := ''{}'', p_rule := null)',
                          '22023', 'invalid_input: product_ids', 'no drinks');
  perform pg_temp.refused('delete from public.product_discounts where product_id = ''latte''', '42501', null, 'direct delete');

  -- one journal row per drink; jsonb's own key order, days stored sorted
  perform public.set_discount(p_product_ids := '{latte}', p_rule := null);
  v_journal := (select max(id) from public.admin_events);
  perform public.set_discount(p_product_ids := '{latte}',
    p_rule := '{"on": true, "pct": 15, "mode": "schedule", "days": [4, 0], "from": 1320, "to": 120}');
  perform pg_temp.act('owner');
  perform pg_temp.eq((select jsonb_agg(jsonb_build_object('actor', actor, 'kind', kind, 'ref', ref, 'before', before, 'after', after))
                        from public.admin_events where id > v_journal),
                     jsonb_build_array(jsonb_build_object('actor', pg_temp.uid('admin'), 'kind', 'discount', 'ref', 'product:latte',
                       'before', null, 'after', '{"on": true, "to": 120, "pct": 15, "days": [0, 4], "from": 1320, "mode": "schedule"}'::jsonb)),
                     'admin_events row');
  perform pg_temp.eq((select (enabled, pct, mode, days, from_min, to_min) from public.product_discounts where product_id = 'latte'),
                     (true, 15::smallint, 'schedule'::text, '{0,4}'::smallint[], 1320::smallint, 120::smallint), 'stored rule');
end;
$$;

select pg_temp.act('testkiosk');
select pg_temp.refused('select public.set_discount(p_product_ids := ''{latte}'', p_rule := null)', '42501', 'forbidden', 'kiosk set_discount');
select pg_temp.act('barista');
select pg_temp.refused('select public.set_discount(p_product_ids := ''{latte}'', p_rule := null)', '42501', 'forbidden', 'barista set_discount');
select pg_temp.act('anon');
select pg_temp.refused('select public.set_discount(p_product_ids := ''{latte}'', p_rule := null)', '42501',
                       'permission denied for function set_discount', 'anon set_discount');

-- 3. place_order with discounts ----------------------------------------------------------------------

select pg_temp.act('admin');
select public.set_discount(p_product_ids := '{latte}',
                           p_rule := '{"on": true, "pct": 20, "mode": "always", "days": [], "from": 1200, "to": 1320}');
select pg_temp.act('testkiosk');
do $$
declare
  l jsonb := pg_temp.line('latte', 450, '{m-oat,s-caramel}');   -- 1390 → 1110 with 20 %, + oat 690 + caramel 150 at full price
  r jsonb;
begin
  -- an old cached kiosk: no priced_at, no discount; its discounted total is refused as before
  perform pg_temp.eq(pg_temp.place(jsonb_build_array(l), 2230) ->> 'status', 'ok', 'old shape, full price');
  perform pg_temp.eq(pg_temp.place(jsonb_build_array(l), 1950) ->> 'status', 'price_changed', 'old shape, discounted total');
  -- a new kiosk
  r := pg_temp.place(jsonb_build_array(l || jsonb_build_object('priced_at', now())), 1950);
  perform pg_temp.eq((r ->> 'status', (r ->> 'total')::int, r ? 'mismatch'), ('ok'::text, 1950, false), 'new shape');
  perform pg_temp.act('owner');
  perform pg_temp.eq((select (unit_price, base_price, discount_pct) from public.order_items where order_id = (r ->> 'id')::uuid),
                     (1950, 1390, 20::smallint), 'stored item');
  perform pg_temp.act('testkiosk');
  -- priced 25 hours ago: clamped to 24 hours ago, the discount was on then too
  r := pg_temp.place(jsonb_build_array(l || jsonb_build_object('priced_at', now() - interval '25 hours')), 1950);
  perform pg_temp.eq((r ->> 'status', (r ->> 'total')::int, r ? 'mismatch'), ('ok'::text, 1950, false), 'priced long ago');
end;
$$;

-- no discount now: a new kiosk that still showed one is kept at its total and flagged
select pg_temp.act('admin');
select public.set_discount(p_product_ids := '{latte}', p_rule := null);
select pg_temp.act('testkiosk');
do $$
declare
  r jsonb := pg_temp.place(jsonb_build_array(pg_temp.line('latte', 450, '{m-oat,s-caramel}') || jsonb_build_object('priced_at', now())), 2130);
begin
  perform pg_temp.eq((r ->> 'status', (r ->> 'total')::int, r -> 'mismatch'), ('ok'::text, 2130, 'true'::jsonb), 'answer');
  perform pg_temp.act('owner');
  perform pg_temp.eq((select (total, price_mismatch) from public.orders where id = (r ->> 'id')::uuid), (2130, true), 'stored order');
  perform pg_temp.eq((select jsonb_agg(jsonb_build_object('kind', kind, 'detail', detail)) from public.kiosk_events where order_id = (r ->> 'id')::uuid),
                     '[{"kind": "price_changed", "detail": {"kept": true, "kiosk": 2130, "server": 2230}}]'::jsonb, 'kiosk event');
end;
$$;

-- 4. Kiosk events ------------------------------------------------------------------------------------

select pg_temp.act('testkiosk');
select public.log_kiosk_event(p_kind := 'not_accepted', p_order := gen_random_uuid(), p_detail := '{"reason": "db-check"}');
select pg_temp.refused('select public.log_kiosk_event(p_kind := ''hacked'', p_order := null, p_detail := ''{}'')',
                       '22023', 'invalid_input: kind', 'unknown kind');
select pg_temp.act('owner');
select pg_temp.eq((select (kind, kiosk_user, detail) from public.kiosk_events where kind = 'not_accepted'),
                  ('not_accepted'::text, pg_temp.uid('testkiosk'), '{"reason": "db-check"}'::jsonb), 'not_accepted stored');

\echo discounts.sql: all checks passed
rollback;
