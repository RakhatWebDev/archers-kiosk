-- Migration 20261226000100_waiting.sql on a throwaway database, one transaction rolled back:
--
--   1. the kiosk logs how long an accepted order waited and an order put together and left; any other kind is still refused
--   2. cancelled_orders: what was ever cancelled of today's and yesterday's orders, and whether it is now; the kiosk's only

begin;
\ir _helpers.psql

update public.settings set value = '1000' where key = 'max_orders_per_min';

create function pg_temp.latte(p_id uuid) returns text
language sql
as $$ select pg_temp.place(jsonb_build_array(pg_temp.line('latte', 450)),
                           (select price from public.product_sizes where id = pg_temp.size_id('latte', 450)), p_id) ->> 'status' $$;

delete from public.orders where status = 'cancelled';
insert into public.orders (id, biz_day, number, here, total, status, cancel_reason)
values ('00000000-0000-4000-8000-00000000000a', public.biz_day(now(), 5) - 1, 9001, true, 0, 'cancelled', 'mistake'),
       ('00000000-0000-4000-8000-00000000000b', public.biz_day(now(), 5) - 2, 9001, true, 0, 'cancelled', 'mistake');

create function pg_temp.heard() returns jsonb
language sql
as $$ select jsonb_object_agg(right(id::text, 1), cancelled) from public.cancelled_orders() $$;

-- 1. The events ------------------------------------------------------------------------------------------

select pg_temp.act('testkiosk');
select public.log_kiosk_event('accepted', '00000000-0000-4000-8000-000000000001', '{"shown_s": 42}');
select public.log_kiosk_event('left', null, '{"cups": 2, "total": 2780}');
select pg_temp.refused('select public.log_kiosk_event(''waited'', null, ''{}'')', '22023', 'invalid_input: kind', 'a kind nobody knows');
select pg_temp.refused('select public.log_kiosk_event(null, null, ''{}'')', '22023', 'invalid_input: kind', 'no kind');
select pg_temp.act('barista');
select pg_temp.refused('select public.log_kiosk_event(''accepted'', null, ''{}'')', '42501', 'forbidden', 'barista logs');

select pg_temp.act('admin');
select pg_temp.eq((select jsonb_agg(jsonb_build_array(kind, order_id, detail) order by id) from public.kiosk_events where kind in ('accepted', 'left')),
                  '[["accepted", "00000000-0000-4000-8000-000000000001", {"shown_s": 42}],
                    ["left", null, {"cups": 2, "total": 2780}]]'::jsonb, 'the admin reads both');

-- 2. The orders the owner cancelled ------------------------------------------------------------------------

select pg_temp.act('testkiosk');
select pg_temp.eq(pg_temp.latte('00000000-0000-4000-8000-000000000002'), 'ok', 'placed');
select pg_temp.eq(pg_temp.heard(), '{"a": true}'::jsonb, 'yesterday''s, not the day before''s, nor one never cancelled');
select pg_temp.act('admin');
select public.cancel_order('00000000-0000-4000-8000-000000000002', true, 'no_show');
select pg_temp.act('testkiosk');
select pg_temp.eq(pg_temp.heard(), '{"2": true, "a": true}'::jsonb, 'the kiosk hears of it');
select pg_temp.act('admin');
select public.cancel_order('00000000-0000-4000-8000-000000000002', false);
select pg_temp.refused('select * from public.cancelled_orders()', '42501', 'forbidden', 'admin');
select pg_temp.act('testkiosk');
select pg_temp.eq(pg_temp.heard(), '{"2": false, "a": true}'::jsonb, 'and that it was put back');
select pg_temp.act('barista');
select pg_temp.refused('select * from public.cancelled_orders()', '42501', 'forbidden', 'barista');
select pg_temp.act('anon');
select pg_temp.refused('select * from public.cancelled_orders()', '42501', 'permission denied for function cancelled_orders', 'anon');

\echo 'waiting.sql: all checks passed'
rollback;
