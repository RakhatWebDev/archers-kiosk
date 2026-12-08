-- Migration D (20261209000300_quality.sql) on a throwaway database: stubs.sql, then every migration in order, then
-- this file with psql -v ON_ERROR_STOP=1. Everything runs in one transaction that is rolled back at the end.
-- A failed check raises «<label>: expected …, got …».
--
--   1. the barista RPCs and their cron jobs are gone; order statuses stay
--   2. calls an old cached kiosk or admin makes still work
--   3. day_summary: «Не сохранены сервером: N» only when N > 0, per order, less orders stored since
--   4. ops_tick: one alert per refused order, any time of day; slices joined; dry runs record nothing; pruning;
--      at most 5 a tick and 20 a business day, the rest in one «И ещё N» line
--   5. Telegram retry: 2xx never again, 429/5xx/timeout/error/lost again, 3 tries at most, no token stored, pruning
--   6. privileges: tg_messages and the new helpers are closed to the API roles

begin;

create temp table r (k text primary key, v jsonb);
grant all on r to public;

create function pg_temp.eq(a anyelement, e anyelement, label text) returns void
language plpgsql
as $$
begin
  if a is distinct from e then
    raise exception '%: expected %, got %', label, e, a;
  end if;
end;
$$;

-- pg_net's worker: the request leaves the queue and its answer is stored
create function pg_temp.answer(p_id bigint, p_code int, p_timed_out boolean default null, p_error text default null)
returns void
language sql
as $$
  delete from net.http_request_queue where id = p_id;
  insert into net._http_response (id, status_code, timed_out, error_msg) values (p_id, p_code, p_timed_out, p_error);
$$;

-- the refused-order alerts of one tick
create function pg_temp.refused(p_tick jsonb) returns text[]
language sql
as $$ select coalesce(array_agg(m ->> 'text' order by n), '{}') from jsonb_array_elements(p_tick -> 'messages')
        with ordinality as t(m, n) where m ->> 'key' = 'refused' $$;

-- the «И ещё N» line of one tick, or null
create function pg_temp.more(p_tick jsonb) returns text
language sql
as $$ select string_agg(m ->> 'text', ' | ') from jsonb_array_elements(p_tick -> 'messages') as t(m)
        where m ->> 'key' = 'refused_more' $$;

-- n refused orders (№p_from..), one second apart, the first the oldest
create function pg_temp.refuse(p_from int, p_n int) returns void
language sql
as $$
  insert into public.kiosk_events (kind, order_id, detail, at)
  select 'send_failed', ('00000000-0000-4000-8001-' || lpad(i::text, 12, '0'))::uuid,
         jsonb_build_object('reason', '22023 x', 'order', jsonb_build_object('p_kiosk_no', i)),
         now() - interval '1 hour' + i * interval '1 second'
    from generate_series(p_from, p_from + p_n - 1) as i
$$;

create function pg_temp.msg(p_text text) returns public.tg_messages
language sql
as $$ select * from public.tg_messages where text = p_text $$;

insert into vault.decrypted_secrets (name, decrypted_secret) values ('telegram_bot_token', 'TEST-TOKEN')
on conflict (name) do update set decrypted_secret = excluded.decrypted_secret;
update public.settings set value = '"-1001234567890"' where key = 'telegram_chat_id';

-- 1. Barista RPCs ----------------------------------------------------------------------------------

do $$
begin
  perform pg_temp.eq(to_regprocedure('public.set_status(uuid, text, text, boolean)') is null, true, 'set_status dropped');
  perform pg_temp.eq(to_regprocedure('public.mark_seen(uuid[])') is null, true, 'mark_seen dropped');
  perform pg_temp.eq(to_regprocedure('public.expire_unpaid()') is null, true, 'expire_unpaid dropped');
  perform pg_temp.eq((select count(*) from cron.job where command ~ '(set_status|mark_seen|expire_unpaid)'), 0::bigint,
                     'cron jobs calling them');
  perform pg_temp.eq((select string_agg(jobname, ',') from cron.job), 'ops_tick', 'cron jobs');
  perform pg_temp.eq((select pg_get_constraintdef(oid) from pg_constraint where conname = 'orders_status_check')
                     ~ 'unpaid.*preparing.*ready.*done.*cancelled.*expired', true, 'order statuses kept');
end;
$$;

-- 2. Old clients ---------------------------------------------------------------------------------

-- An old cached kiosk: place_order with its 6 named arguments, heartbeat with 2, log_kiosk_event, server_now.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-00000000000a", "app_metadata": {"role": "kiosk"}}';
do $$
declare
  v_line jsonb := (select jsonb_build_array(jsonb_build_object('product_id', 'latte', 'size_id', id, 'modifier_ids', '[]'::jsonb, 'qty', 1))
                     from public.product_sizes where product_id = 'latte' and not archived order by sort limit 1);
  v_price int := (select price from public.product_sizes where product_id = 'latte' and not archived order by sort limit 1);
begin
  insert into r values ('old_place', public.place_order(p_id := '00000000-0000-4000-8000-0000000000b1', p_lines := v_line,
    p_name := 'old', p_here := true, p_comment := null, p_expected_total := v_price));
  insert into r values ('new_place', public.place_order(p_id := '00000000-0000-4000-8000-0000000000b2', p_lines := v_line,
    p_name := 'new', p_here := true, p_comment := null, p_expected_total := v_price, p_kiosk_no := 7));
  perform public.heartbeat(p_device := 'kiosk-test', p_version := 'old');
  perform public.heartbeat(p_device := 'kiosk-test', p_version := 'new', p_pending := 0, p_error := null);
  perform public.server_now();
  perform public.staff_pin_local();
  -- A: refused (22023), logged twice by a retried flush; B: the 5th refusal of an order that got through later;
  -- an old event without an order
  perform public.log_kiosk_event(p_kind := 'send_failed', p_order := '00000000-0000-4000-8000-0000000000a1',
    p_detail := '{"reason": "22023 invalid_input: name", "order": {"p_id": "00000000-0000-4000-8000-0000000000a1", "p_kiosk_no": 12, "p_expected_total": 2230}}');
  perform public.log_kiosk_event(p_kind := 'send_failed', p_order := '00000000-0000-4000-8000-0000000000a1',
    p_detail := '{"reason": "22023 invalid_input: name", "order": {"p_id": "00000000-0000-4000-8000-0000000000a1", "p_kiosk_no": 12, "p_expected_total": 2230}}');
  perform public.log_kiosk_event(p_kind := 'send_failed', p_order := '00000000-0000-4000-8000-0000000000b2',
    p_detail := '{"reason": "42501 forbidden"}');
  perform public.log_kiosk_event(p_kind := 'send_failed', p_order := null, p_detail := '{}');
end;
$$;
reset role;

do $$
begin
  perform pg_temp.eq((select v ->> 'status' from r where k = 'old_place'), 'ok', 'old kiosk place_order');
  perform pg_temp.eq((select v ->> 'status' from r where k = 'new_place'), 'ok', 'new kiosk place_order');
  perform pg_temp.eq((select kiosk_no from public.orders where id = '00000000-0000-4000-8000-0000000000b2'), 7, 'kiosk_no');
  perform pg_temp.eq((select app_version from public.devices where id = 'kiosk-test'), 'new', 'heartbeat');
end;
$$;

-- An old cached admin: stop-list, «Пауза», «Отправить тест».
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-00000000000c", "app_metadata": {"role": "admin"}}';
do $$
begin
  perform public.set_available('product', 'latte', false);
  perform public.set_available('product', 'latte', true);
  perform public.set_paused(false);
  insert into r values ('tg_test', public.tg_test());
  -- 6. no API role reads the messages
  begin
    perform 1 from public.tg_messages;
    raise exception 'admin read tg_messages';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

do $$
begin
  perform pg_temp.eq((select v from r where k = 'tg_test'), '{"chat": true, "token": true}'::jsonb, 'tg_test answer');
  perform pg_temp.eq((pg_temp.msg('Тест: киоск Archer''s Coffee подключён')).tries, 1, 'tg_test recorded');
end;
$$;

-- 3. day_summary -------------------------------------------------------------------------------------

do $$
declare
  v_day date := (now() at time zone 'UTC')::date;   -- the business day: its 05:00 Almaty is 00:00 UTC
  v_lines text[] := string_to_array(public.day_summary(v_day), E'\n');
begin
  -- A counts once; B was stored; the event without an order is not an order
  perform pg_temp.eq(v_lines[5], 'Не приняты на экране: 0', 'summary line 5');
  perform pg_temp.eq(v_lines[6], 'Не сохранены сервером: 1', 'summary line 6');
  perform pg_temp.eq(v_lines[7], 'Ошибки киоска: 0', 'summary line 7');
  -- none refused: no line
  perform pg_temp.eq(array_length(string_to_array(public.day_summary(v_day - 1), E'\n'), 1), 6, 'lines without refused');
  perform pg_temp.eq(public.day_summary(v_day - 1) like '%сохранены%', false, 'no line when 0');
end;
$$;

-- 4. Refused-order alerts -------------------------------------------------------------------------

-- C: only a reason (its order stays on the iPad); D: an order in two slices, the second not here yet;
-- F: refused more than a day ago (never alerted)
insert into public.kiosk_events (kind, order_id, detail, at) values
  ('send_failed', '00000000-0000-4000-8000-0000000000c1', '{"reason": "unknown"}', now()),
  ('send_failed', '00000000-0000-4000-8000-0000000000d1',
   jsonb_build_object('reason', '22023 x', 'part', 1, 'parts', 2, 'order_json', '{"p_id": "00000000-0000-4000-8000-0000000000d1", "p_kio'), now()),
  ('send_failed', '00000000-0000-4000-8000-0000000000f1', '{"reason": "22023 x", "order": {"p_kiosk_no": 1}}',
   now() - interval '25 hours');

do $$
declare
  v_tick jsonb;
begin
  -- a dry run sees A and records nothing
  perform pg_temp.eq(pg_temp.refused(public.ops_tick(p_now := now(), p_dry := true)),
                     array['⚠️ Заказ не сохранён сервером: №12, 2 230 ₸'], 'dry run');
  perform pg_temp.eq((select count(*) from public.ops_state where key like 'refused:%'), 0::bigint, 'dry run state');

  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq(pg_temp.refused(v_tick), array['⚠️ Заказ не сохранён сервером: №12, 2 230 ₸'], 'tick 1: A only');
  perform pg_temp.eq((pg_temp.msg('⚠️ Заказ не сохранён сервером: №12, 2 230 ₸')).state, 'sending', 'alert sent');
  perform pg_temp.eq(pg_temp.refused(public.ops_tick(p_now := now())), '{}'::text[], 'tick 2: deduped');

  -- D's second slice arrives; C has waited 15 minutes
  insert into public.kiosk_events (kind, order_id, detail) values ('send_failed', '00000000-0000-4000-8000-0000000000d1',
    jsonb_build_object('reason', '22023 x', 'part', 2, 'parts', 2, 'order_json', 'sk_no": 5, "p_expected_total": 990}'));
  update public.kiosk_events set at = now() - interval '16 minutes' where order_id = '00000000-0000-4000-8000-0000000000c1';
  perform pg_temp.eq(pg_temp.refused(public.ops_tick(p_now := now())),
                     array['⚠️ Заказ не сохранён сервером', '⚠️ Заказ не сохранён сервером: №5, 990 ₸'], 'tick 3: C, D');
  perform pg_temp.eq(pg_temp.refused(public.ops_tick(p_now := now())), '{}'::text[], 'tick 4: deduped');

  -- E: closed all day and stored nowhere — alerted at once; G: refused, then stored after all — never alerted
  update public.settings set value = jsonb_build_object('days', (select jsonb_agg('{"mode": "closed", "from": 0, "to": 0}'::jsonb)
                                                                    from generate_series(1, 7)))
   where key = 'hours';
  insert into public.kiosk_events (kind, order_id, detail) values
    ('send_failed', '00000000-0000-4000-8000-0000000000e1', '{"reason": "22023 x", "order": {"p_expected_total": 1500}}'),
    ('send_failed', '00000000-0000-4000-8000-0000000000b1', '{"reason": "22023 x", "order": {"p_kiosk_no": 2}}');
  perform pg_temp.eq(pg_temp.refused(public.ops_tick(p_now := now())), array['⚠️ Заказ не сохранён сервером: 1 500 ₸'],
                     'closed: E, not the stored order');

  -- states older than 2 days are pruned (their events are out of the 1-day window by then); younger ones stay
  update public.ops_state set at = now() - interval '3 days' where key = 'refused:00000000-0000-4000-8000-0000000000a1';
  update public.kiosk_events set at = now() - interval '3 days' where order_id = '00000000-0000-4000-8000-0000000000a1';
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq((select array_agg(key order by key) from public.ops_state where key like 'refused:%'),
                     array['refused:00000000-0000-4000-8000-0000000000c1', 'refused:00000000-0000-4000-8000-0000000000d1',
                           'refused:00000000-0000-4000-8000-0000000000e1'], 'refused states after pruning');
end;
$$;

-- a flood: 40 refused in one tick (C, D and E were alerted today: 3 of the day's 20)
do $$
declare
  v_tick jsonb;
begin
  perform pg_temp.refuse(1, 40);
  v_tick := public.ops_tick(p_now := now(), p_dry := true);
  perform pg_temp.eq((cardinality(pg_temp.refused(v_tick)), pg_temp.more(v_tick)),
                     (5, '⚠️ И ещё 35 заказов не сохранены сервером'::text), 'flood dry run');
  perform pg_temp.eq((select count(*) from public.ops_state where key like 'refused:%'), 3::bigint, 'flood dry run state');

  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq(pg_temp.refused(v_tick), array['⚠️ Заказ не сохранён сервером: №1', '⚠️ Заказ не сохранён сервером: №2',
                     '⚠️ Заказ не сохранён сервером: №3', '⚠️ Заказ не сохранён сервером: №4',
                     '⚠️ Заказ не сохранён сервером: №5'], 'flood: the 5 oldest');
  perform pg_temp.eq(pg_temp.more(v_tick), '⚠️ И ещё 35 заказов не сохранены сервером', 'flood: one line for the rest');
  perform pg_temp.eq((select count(*) from public.tg_messages where text like '⚠️ И ещё%'), 1::bigint, 'flood line sent');
  perform pg_temp.eq((select count(*) filter (where value @> '{"alerted": true}') || '/' || count(*) from public.ops_state
                       where key like 'refused:00000000-0000-4000-8001-%'), '5/40', 'flood: all 40 marked, 5 alerted');
  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq((pg_temp.refused(v_tick), pg_temp.more(v_tick)), ('{}'::text[], null::text), 'flood: next tick none');

  -- 8 of the day's 20 used: 5, 5, then the last 2; then only the line
  perform pg_temp.refuse(101, 6);
  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq((cardinality(pg_temp.refused(v_tick)), pg_temp.more(v_tick)),
                     (5, '⚠️ И ещё 1 заказ не сохранён сервером'::text), 'day: 13');
  perform pg_temp.refuse(201, 6);
  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq((cardinality(pg_temp.refused(v_tick)), pg_temp.more(v_tick)),
                     (5, '⚠️ И ещё 1 заказ не сохранён сервером'::text), 'day: 18');
  perform pg_temp.refuse(301, 6);
  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq((pg_temp.refused(v_tick), pg_temp.more(v_tick)),
                     (array['⚠️ Заказ не сохранён сервером: №301', '⚠️ Заказ не сохранён сервером: №302'],
                      '⚠️ И ещё 4 заказа не сохранены сервером'::text), 'day: 20');
  perform pg_temp.refuse(401, 2);
  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq((cardinality(pg_temp.refused(v_tick)), pg_temp.more(v_tick)),
                     (0, '⚠️ И ещё 2 заказа не сохранены сервером'::text), 'day cap: only the line');
  -- the next business day starts again
  update public.ops_state set at = at - interval '1 day' where key like 'refused:%' and value @> '{"alerted": true}';
  perform pg_temp.refuse(501, 1);
  perform pg_temp.eq(pg_temp.refused(public.ops_tick(p_now := now())), array['⚠️ Заказ не сохранён сервером: №501'],
                     'next day: alerted again');
end;
$$;

-- 5. Telegram retry ---------------------------------------------------------------------------------

do $$
declare
  v_old bigint;
begin
  perform pg_temp.eq(public.tg_send('m-ok'), true, 'tg_send');
  perform pg_temp.eq((select timeout_milliseconds from net.http_request_queue where id = (pg_temp.msg('m-ok')).request_id), 20000,
                     'pg_net timeout');
  perform public.tg_send('m-flaky');
  perform public.tg_send('m-error');
  perform public.tg_send('m-queued');
  perform public.tg_send('m-lost');
  perform public.tg_send('m-fresh');
  perform public.tg_send('m-stale');
  perform public.tg_send('m-old');
  perform public.tg_send('m-late');
  perform pg_temp.eq(((pg_temp.msg('m-ok')).tries, (pg_temp.msg('m-ok')).state), (1, 'sending'::text), 'recorded');
  -- no stored column holds the token, which lives only in the request URL
  perform pg_temp.eq((select count(*) from public.tg_messages t where t::text like '%TEST-TOKEN%'), 0::bigint, 'no token stored');
  perform pg_temp.eq((select string_agg(column_name::text, ',' order by ordinal_position) from information_schema.columns
                       where table_schema = 'public' and table_name = 'tg_messages'),
                     'id,chat,text,request_id,tries,state,created_at,sent_at', 'tg_messages columns');

  perform pg_temp.answer((pg_temp.msg('m-ok')).request_id, 200);
  perform pg_temp.answer((pg_temp.msg('m-flaky')).request_id, 429);
  perform pg_temp.answer((pg_temp.msg('m-error')).request_id, null, null, 'Couldn''t resolve host name');
  update public.tg_messages set sent_at = now() - interval '30 minutes' where text = 'm-queued';
  delete from net.http_request_queue where id in ((pg_temp.msg('m-lost')).request_id, (pg_temp.msg('m-fresh')).request_id,
                                                  (pg_temp.msg('m-stale')).request_id);
  update public.tg_messages set sent_at = now() - interval '20 minutes' where text = 'm-lost';
  update public.tg_messages set sent_at = now() - interval '2 hours' where text = 'm-stale';
  update public.tg_messages set created_at = now() - interval '25 hours' where text = 'm-old';
  -- a 500 answered while cron was down for 3 hours
  perform pg_temp.answer((pg_temp.msg('m-late')).request_id, 500);
  update public.tg_messages set sent_at = now() - interval '3 hours' where text = 'm-late';
  v_old := (pg_temp.msg('m-flaky')).request_id;

  -- a dry run judges nothing
  perform public.ops_tick(p_now := now(), p_dry := true);
  perform pg_temp.eq((pg_temp.msg('m-flaky')).tries, 1, 'dry run: no retry');

  perform public.ops_tick(p_now := now());
  perform pg_temp.eq(((pg_temp.msg('m-ok')).state, (pg_temp.msg('m-ok')).tries), ('sent'::text, 1), 'm-ok sent');
  perform pg_temp.eq(((pg_temp.msg('m-flaky')).state, (pg_temp.msg('m-flaky')).tries), ('sending'::text, 2), 'm-flaky 429: again');
  perform pg_temp.eq((pg_temp.msg('m-flaky')).request_id <> v_old, true, 'm-flaky new request');
  perform pg_temp.eq((select (url, body, timeout_milliseconds) from net.http_request_queue where id = (pg_temp.msg('m-flaky')).request_id),
                     ('https://api.telegram.org/botTEST-TOKEN/sendMessage'::text,
                      '{"chat_id": "-1001234567890", "text": "m-flaky"}'::jsonb, 20000), 'retry request rebuilt from Vault');
  perform pg_temp.eq(((pg_temp.msg('m-late')).state, (pg_temp.msg('m-late')).tries), ('failed'::text, 1), 'm-late: stale, given up');
  perform pg_temp.eq((select count(*) from net.http_request_queue where body ->> 'text' = 'm-late'), 0::bigint, 'm-late not resent');
  perform pg_temp.eq((pg_temp.msg('m-error')).tries, 2, 'm-error: again');
  perform pg_temp.eq(((pg_temp.msg('m-queued')).state, (pg_temp.msg('m-queued')).tries), ('sending'::text, 1), 'm-queued waits');
  perform pg_temp.eq(((pg_temp.msg('m-lost')).state, (pg_temp.msg('m-lost')).tries), ('sending'::text, 2), 'm-lost: again');
  perform pg_temp.eq(((pg_temp.msg('m-fresh')).state, (pg_temp.msg('m-fresh')).tries), ('sending'::text, 1), 'm-fresh waits');
  perform pg_temp.eq(((pg_temp.msg('m-stale')).state, (pg_temp.msg('m-stale')).tries), ('failed'::text, 1), 'm-stale given up');
  perform pg_temp.eq((select count(*) from public.tg_messages where text = 'm-old'), 0::bigint, 'pruned after 24 h');

  -- the 3rd try is the last
  perform pg_temp.answer((pg_temp.msg('m-flaky')).request_id, 502);
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq((pg_temp.msg('m-flaky')).tries, 3, 'm-flaky 3rd try');
  perform pg_temp.answer((pg_temp.msg('m-flaky')).request_id, null, true, 'Timeout of 5000 ms reached');
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq(((pg_temp.msg('m-flaky')).state, (pg_temp.msg('m-flaky')).tries), ('failed'::text, 3), 'm-flaky given up');
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq((pg_temp.msg('m-flaky')).tries, 3, 'm-flaky stays given up');
  perform pg_temp.eq((select count(*) from net.http_request_queue where body ->> 'text' in ('m-ok', 'm-flaky')), 0::bigint,
                     'nothing queued again for m-ok, m-flaky');

  -- a 2xx stays sent whatever comes later
  perform public.ops_tick(p_now := now() + interval '2 hours');
  perform pg_temp.eq(((pg_temp.msg('m-ok')).state, (pg_temp.msg('m-ok')).tries), ('sent'::text, 1), 'm-ok never again');

  -- no bot token: no try counted
  delete from vault.decrypted_secrets where name = 'telegram_bot_token';
  perform pg_temp.answer((pg_temp.msg('m-error')).request_id, 500);
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq(((pg_temp.msg('m-error')).state, (pg_temp.msg('m-error')).tries), ('sending'::text, 2), 'no token: waits');
  perform pg_temp.eq(public.tg_send('m-none'), false, 'tg_send without token');
  perform pg_temp.eq((select count(*) from public.tg_messages where text = 'm-none'), 0::bigint, 'nothing recorded without token');
  insert into vault.decrypted_secrets (name, decrypted_secret) values ('telegram_bot_token', 'TEST-TOKEN');
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq((pg_temp.msg('m-error')).tries, 3, 'token back: again');

  -- no chat: nothing sent or recorded
  update public.settings set value = 'null' where key = 'telegram_chat_id';
  perform pg_temp.eq(public.tg_send('m-nochat'), false, 'tg_send without chat');
  perform pg_temp.eq((select count(*) from public.tg_messages where text = 'm-nochat'), 0::bigint, 'nothing recorded without chat');
  update public.settings set value = '"-1001234567890"' where key = 'telegram_chat_id';

  -- an answer stored before the try was made is another request's (pg_net's ids reused after a reset)
  perform public.tg_send('m-reused');
  delete from net.http_request_queue where id = (pg_temp.msg('m-reused')).request_id;
  insert into net._http_response (id, status_code, created) values ((pg_temp.msg('m-reused')).request_id, 200, now() - interval '1 hour');
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq(((pg_temp.msg('m-reused')).state, (pg_temp.msg('m-reused')).tries), ('sending'::text, 1), 'm-reused: old answer ignored');
  update public.tg_messages set sent_at = now() - interval '20 minutes' where text = 'm-reused';
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq(((pg_temp.msg('m-reused')).state, (pg_temp.msg('m-reused')).tries), ('sending'::text, 2), 'm-reused: lost, again');

  -- a broken retry never stops the alerts
  alter table net._http_response rename to _http_response_away;
  insert into public.kiosk_events (kind, order_id, detail) values
    ('send_failed', '00000000-0000-4000-8000-0000000000e2', '{"reason": "22023 x", "order": {"p_kiosk_no": 9}}');
  perform pg_temp.eq(pg_temp.refused(public.ops_tick(p_now := now())), array['⚠️ Заказ не сохранён сервером: №9'], 'alert without retry');
  perform pg_temp.eq((pg_temp.msg('⚠️ Заказ не сохранён сервером: №9')).tries, 1, 'alert sent without retry');
  alter table net._http_response_away rename to _http_response;
end;
$$;

-- 6. Privileges ------------------------------------------------------------------------------------

do $$
declare
  v_role text;
  v_fn   text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    perform pg_temp.eq(has_table_privilege(v_role, 'public.tg_messages', 'select'), false, v_role || ' reads tg_messages');
    perform pg_temp.eq(has_table_privilege(v_role, 'public.tg_messages', 'insert'), false, v_role || ' writes tg_messages');
    foreach v_fn in array array['public.tg_post(text, text)', 'public.tg_retry(timestamptz)', 'public.refused_order(uuid)',
                                'public.refused_text(jsonb)', 'public.tg_send(text)', 'public.day_summary(date)',
                                'public.ops_tick(timestamptz, boolean, text, jsonb)'] loop
      perform pg_temp.eq(has_function_privilege(v_role, v_fn, 'execute'), false, v_role || ' executes ' || v_fn);
    end loop;
  end loop;
  perform pg_temp.eq((select relrowsecurity from pg_class where oid = 'public.tg_messages'::regclass), true, 'tg_messages RLS');
end;
$$;

set local role anon;
do $$
begin
  perform 1 from public.tg_messages;
  raise exception 'anon read tg_messages';
exception when insufficient_privilege then
  null;
end;
$$;
reset role;

\echo quality.sql: all checks passed
rollback;
