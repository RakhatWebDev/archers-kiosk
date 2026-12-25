-- Operations RPCs (20261201123724_ops.sql, 20261209000100_hours_ops.sql, 20261209000200_review_fixes.sql) on a
-- throwaway database, one transaction rolled back:
--
--   1. stop-list, price and pause round-trip as the kiosk reads them, one admin_events row each
--   2. who may call them: the kiosk and the barista get 'forbidden', anon the missing privilege
--   3. heartbeat and server time; kiosk events
--   4. ops_tick dry runs on a Monday in 2030: offline, pending, opening and summary alerts, nothing recorded

begin;
\ir _helpers.psql

create temp table r (k text primary key, v jsonb);
grant all on r to public;
insert into r values ('since', to_jsonb(coalesce((select max(id) from public.admin_events), 0)));

-- one dry tick watching the run's own device, by Mon–Sun 08:00–22:00
create function pg_temp.tick(p_now timestamptz) returns jsonb
language sql
as $$ select public.ops_tick(p_now := p_now, p_dry := true, p_device := 'db-check-kiosk',
                             p_hours := jsonb_build_object('days', (select jsonb_agg('{"mode": "open", "from": 480, "to": 1320}'::jsonb)
                                                                       from generate_series(1, 7)))) -> 'messages' $$;

create function pg_temp.keys(p_messages jsonb) returns text[]
language sql
immutable
as $$ select coalesce(array_agg(m ->> 'key' order by n), '{}') from jsonb_array_elements(p_messages) with ordinality as t(m, n) $$;

-- 1. Round-trips ------------------------------------------------------------------------------------

select pg_temp.act('admin');
select public.set_price(p_kind := 'size', p_id := pg_temp.size_id('latte', 350)::text, p_price := 1350);
select pg_temp.act('barista');
select public.set_available(p_kind := 'modifier', p_id := 'm-oat', p_available := false);
select public.set_paused(p_paused := true);
select pg_temp.act('kiosk');
select pg_temp.eq((select price from public.product_sizes where id = pg_temp.size_id('latte', 350)), 1350, 'menu price');
select pg_temp.eq((select available from public.modifiers where id = 'm-oat'), false, 'm-oat available');
select pg_temp.eq((select value from public.settings where key = 'kiosk_paused'), 'true'::jsonb, 'paused');

select pg_temp.act('admin');
select public.set_price(p_kind := 'size', p_id := pg_temp.size_id('latte', 350)::text, p_price := 1290);
select pg_temp.act('barista');
select public.set_available(p_kind := 'modifier', p_id := 'm-oat', p_available := true);
select public.set_paused(p_paused := false);
select pg_temp.act('admin');
select pg_temp.refused('select public.set_price(p_kind := ''size'', p_id := ''latte'', p_price := 1290)', '22023', 'invalid_input: id', 'size id not a number');
select pg_temp.refused('select public.set_price(p_kind := ''modifier'', p_id := ''m-oat'', p_price := 100001)', '22023', 'invalid_input: price', 'price too high');
select pg_temp.refused('select public.set_available(p_kind := ''product'', p_id := ''no-such'', p_available := true)', '22023', 'invalid_input: id', 'unknown drink');

select pg_temp.act('owner');
select pg_temp.eq((select jsonb_agg(jsonb_build_array(actor = pg_temp.uid(case kind when 'price' then 'admin' else 'barista' end), kind, ref, before, after) order by id)
                     from public.admin_events where id > (select (v #>> '{}')::bigint from r where k = 'since')),
                  jsonb_build_array(
                    jsonb_build_array(true, 'price', 'size:' || pg_temp.size_id('latte', 350), 1290, 1350),
                    '[true, "available", "modifier:m-oat", null, false]'::jsonb, '[true, "pause", "kiosk_paused", null, true]'::jsonb,
                    jsonb_build_array(true, 'price', 'size:' || pg_temp.size_id('latte', 350), 1350, 1290),
                    '[true, "available", "modifier:m-oat", null, true]'::jsonb, '[true, "pause", "kiosk_paused", null, false]'::jsonb),
                  'admin_events rows');

-- 2. Who may call -----------------------------------------------------------------------------------

-- The role check itself, not a missing grant; the arguments change nothing if a role slips through.
select pg_temp.act('testkiosk');
select pg_temp.refused('select public.set_available(p_kind := ''modifier'', p_id := ''m-oat'', p_available := true)', '42501', 'forbidden', 'kiosk set_available');
select pg_temp.refused('select public.set_paused(p_paused := false)', '42501', 'forbidden', 'kiosk set_paused');
select pg_temp.refused('select public.set_price(p_kind := ''modifier'', p_id := ''m-oat'', p_price := 690)', '42501', 'forbidden', 'kiosk set_price');
select pg_temp.act('barista');
select pg_temp.refused(format('select public.set_price(p_kind := ''size'', p_id := %L, p_price := 1290)', pg_temp.size_id('latte', 350)),
                       '42501', 'forbidden', 'barista set_price');
select pg_temp.act('admin');
select pg_temp.refused('select public.heartbeat(p_device := ''admin'', p_version := ''dev'')', '42501', 'forbidden', 'admin heartbeat');
select pg_temp.refused('select public.log_kiosk_event(p_kind := ''send_failed'', p_order := null, p_detail := ''{}'')', '42501', 'forbidden', 'admin log_kiosk_event');

-- The privilege error itself, so a missing revoke cannot hide behind the functions' own role checks.
select pg_temp.act('anon');
do $$
declare
  c record;
begin
  for c in select * from (values
      ('set_available', 'select public.set_available(p_kind := ''product'', p_id := ''latte'', p_available := true)'),
      ('set_price', 'select public.set_price(p_kind := ''modifier'', p_id := ''m-oat'', p_price := 690)'),
      ('set_paused', 'select public.set_paused(p_paused := false)'),
      ('heartbeat', 'select public.heartbeat(p_device := ''anon'', p_version := ''dev'')'),
      ('server_now', 'select public.server_now()'),
      ('log_kiosk_event', 'select public.log_kiosk_event(p_kind := ''send_failed'', p_order := null, p_detail := ''{}'')')
    ) as t(fn, sql) loop
    perform pg_temp.refused(c.sql, '42501', 'permission denied for function ' || c.fn, 'anon ' || c.fn);
  end loop;
end;
$$;

-- 3. Heartbeat, server time, kiosk events -------------------------------------------------------------

select pg_temp.act('testkiosk');
select public.heartbeat(p_device := 'test-kiosk', p_version := 'dev');
select public.log_kiosk_event(p_kind := 'send_failed', p_order := null, p_detail := '{}');
select pg_temp.refused('select public.log_kiosk_event(p_kind := ''hacked'', p_order := null, p_detail := ''{}'')', '22023', 'invalid_input: kind', 'unknown kind');
select pg_temp.refused(format('select public.log_kiosk_event(p_kind := ''send_failed'', p_order := null, p_detail := %L)',
                              jsonb_build_object('x', repeat('x', 2000))), '22023', 'invalid_input: detail', 'detail too big');
select pg_temp.act('barista');
select pg_temp.eq((select (kind, app_version, last_seen) from public.devices where id = 'test-kiosk'),
                  ('kiosk'::text, 'dev'::text, public.server_now()), 'device');
select pg_temp.eq((select count(*) from public.kiosk_events where kind = 'send_failed' and kiosk_user = pg_temp.uid('testkiosk')), 1::bigint,
                  'kiosk event');

-- 4. ops_tick dry runs ----------------------------------------------------------------------------------

select pg_temp.act('admin');
select public.set_available(p_kind := 'product', p_id := 'red-arrow', p_available := false);
select pg_temp.act('owner');
-- Telegram set up, so a real tick would send
insert into vault.decrypted_secrets (name, decrypted_secret) values ('telegram_bot_token', 'TEST-TOKEN');
update public.settings set value = '"-1001234567890"' where key = 'telegram_chat_id';
insert into public.devices (id, kind, app_version, last_seen, pending, pending_since)
values ('db-check-kiosk', 'kiosk', 'db-check', '2030-01-07T11:40:00+05:00', 2, '2030-01-07T11:49:00+05:00');

do $$
declare
  v_noon  jsonb := pg_temp.tick('2030-01-07T12:00:00+05:00');
  v_night jsonb;
  v_late  jsonb;
begin
  -- Sunday's summary too: the first tick of a day sends the day before when nothing sent it yet
  perform pg_temp.eq(pg_temp.keys(v_noon), array['offline', 'pending', 'opening', 'summary'], 'keys at 12:00');
  perform pg_temp.eq(v_noon -> 0 ->> 'text', '⚠️ Киоск не на связи с 11:40', 'offline text');
  perform pg_temp.eq(v_noon -> 1 ->> 'text', '⚠️ Неотправленные заказы: 2', 'pending text');
  perform pg_temp.eq(v_noon -> 2 ->> 'text', '☕ Открылись. Сегодня нет: Красная стрела', 'opening text');
  perform pg_temp.eq(split_part(v_noon -> 3 ->> 'text', E'\n', 1), '📊 Итоги дня 06.01, воскресенье', 'summary title');

  -- closed after 22:00: no offline alert, Monday's summary; a dry run recorded nothing, so Sunday's comes again
  v_night := pg_temp.tick('2030-01-07T23:00:00+05:00');
  perform pg_temp.eq(pg_temp.keys(v_night), array['pending', 'summary', 'summary'], 'keys at 23:00');
  perform pg_temp.eq((string_to_array(v_night -> 2 ->> 'text', E'\n'))[1:2], array['📊 Итоги дня 07.01, понедельник', 'Заказов не было'], 'summary text');

  -- silence while closed does not count: unseen since Monday's closing, no alert at Tuesday's opening, one 15 open
  -- minutes later
  update public.devices set last_seen = '2030-01-07T22:00:00+05:00' where id = 'db-check-kiosk';
  perform pg_temp.eq(pg_temp.keys(pg_temp.tick('2030-01-08T08:05:00+05:00')), array['pending', 'opening', 'summary'], 'keys at Tue 08:05');
  v_late := pg_temp.tick('2030-01-08T08:15:00+05:00');
  perform pg_temp.eq(pg_temp.keys(v_late), array['offline', 'pending', 'opening', 'summary'], 'keys at Tue 08:15');
  perform pg_temp.eq(v_late -> 0 ->> 'text', '⚠️ Киоск не на связи с 22:00', 'offline text after the night');

  perform pg_temp.eq((select count(*) from public.ops_state), 0::bigint, 'dry run state rows');
  perform pg_temp.eq((select count(*) from net.http_request_queue), 0::bigint, 'dry run sends nothing');
end;
$$;

\echo ops.sql: all checks passed
rollback;
