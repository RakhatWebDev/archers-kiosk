-- Migration E (20261209000400_pilot.sql) on a throwaway database, one transaction rolled back:
--
--   1. acceptance_time() and biz_day() against src/discount.vectors.json acceptanceTime (the TS tests' vectors): the
--      48 h and 5 min bounds, 04:50 accepted / 06:00 sent, a forged far time, none
--   2. place_order dates an order by p_accepted_at: biz_day and the number of that day, accepted_at stored,
--      created_at the arrival; a time out of bounds (or none) is now(); a retry keeps the first answer
--   3. old signatures: 6 and 7 named arguments still place orders (accepted = now()); one place_order only
--   4. the plombir shake's English name and description; Russian and Kazakh as seeded
--   5. closed dates: set_hours stores, prunes past dates, keeps them for an old admin, refuses a broken list; ops_tick
--      sends no opening alert and no summary on a closed date without orders (the vectors: hours.sql)
--   6. the outside watchdog: set_healthcheck_url validates (hc-ping.com only), clears, journals without the URL, is
--      the admin's alone; the URL is read only through healthcheck_url (admin); ops_tick pings it with a GET when set,
--      not in a dry run, and a failing or missing pg_net never fails the tick

begin;
\ir _helpers.psql

create temp table v as select :'discount_vectors'::jsonb as d;
grant select on v to public;

update public.settings set value = '1000' where key = 'max_orders_per_min';

-- 1. Vectors ---------------------------------------------------------------------------------------

do $$
declare
  x jsonb;
  t timestamptz;
  n int := 0;
begin
  for x in select jsonb_array_elements(d -> 'acceptanceTime') from v loop
    t := public.acceptance_time((x ->> 'at')::timestamptz, (x ->> 'now')::timestamptz);
    perform pg_temp.eq(t, (x ->> 'use')::timestamptz, x ->> 'name');
    perform pg_temp.eq(public.biz_day(t, 5), (x ->> 'day')::date, (x ->> 'name') || ': day');
    n := n + 1;
  end loop;
  perform pg_temp.eq(n >= 10, true, 'vectors read');
  -- the bounds to the microsecond (the vectors stop at the millisecond)
  perform pg_temp.eq(public.acceptance_time('2026-12-06T05:59:59.999999Z', '2026-12-08T06:00:00Z'),
                     '2026-12-08T06:00:00Z'::timestamptz, '48 h and 1 µs');
  perform pg_temp.eq(public.acceptance_time('2026-12-08T06:05:00.000001Z', '2026-12-08T06:00:00Z'),
                     '2026-12-08T06:00:00Z'::timestamptz, '5 min and 1 µs');
end;
$$;

-- 2. place_order with p_accepted_at ------------------------------------------------------------------

create temp table r (k text primary key, v jsonb);
grant all on r to public;

create function pg_temp.place_at(p_at timestamptz, p_id uuid default gen_random_uuid()) returns jsonb
language sql
as $$ select public.place_order(p_id := p_id, p_lines := jsonb_build_array(pg_temp.line('latte', 450)), p_name := 'db-check',
                                p_here := true, p_comment := null,
                                p_expected_total := (select price from public.product_sizes where id = pg_temp.size_id('latte', 450)),
                                p_kiosk_no := null, p_accepted_at := p_at) $$;

select pg_temp.act('testkiosk');
do $$
declare
  v_past timestamptz := now() - interval '25 hours';   -- always another business day than now()
  v_day  date := public.biz_day(v_past, 5);
  a      jsonb;
begin
  -- a later number of that day, whatever the day already holds
  insert into r values ('past1', pg_temp.place_at(v_past));
  insert into r values ('past2', pg_temp.place_at(v_past + interval '1 minute'));
  select v into a from r where k = 'past1';
  perform pg_temp.eq((a ->> 'status', a ->> 'biz_day'), ('ok'::text, v_day::text), 'accepted 25 h ago: its own day');
  perform pg_temp.eq(v_day <> public.biz_day(now(), 5), true, 'not today');
  perform pg_temp.eq((select v ->> 'number' from r where k = 'past2')::int, (a ->> 'number')::int + 1, 'next number of that day');

  -- the bounds, in one transaction where now() stands still
  insert into r values ('b48', pg_temp.place_at(now() - interval '48 hours'));
  insert into r values ('b48+', pg_temp.place_at(now() - interval '48 hours' - interval '1 microsecond'));
  insert into r values ('b5', pg_temp.place_at(now() + interval '5 minutes'));
  insert into r values ('b5+', pg_temp.place_at(now() + interval '5 minutes 1 microsecond'));
  insert into r values ('far', pg_temp.place_at('2001-01-01T00:00:00Z'));
  insert into r values ('future', pg_temp.place_at('2099-12-31T23:00:00Z'));
  insert into r values ('none', pg_temp.place_at(null));
end;
$$;

select pg_temp.act('owner');
do $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = (select (v ->> 'id')::uuid from r where k = 'past1');
  perform pg_temp.eq((o.accepted_at, o.created_at), (now() - interval '25 hours', now()), 'accepted_at stored, created_at the arrival');
  perform pg_temp.eq(o.biz_day, public.biz_day(now() - interval '25 hours', 5), 'stored biz_day');
  perform pg_temp.eq((select last from public.day_counters where biz_day = o.biz_day),
                     (select v ->> 'number' from r where k = 'past2')::int, 'that day''s counter');

  select * into o from public.orders where id = (select (v ->> 'id')::uuid from r where k = 'b48');
  perform pg_temp.eq((o.accepted_at, o.biz_day), (now() - interval '48 hours', public.biz_day(now() - interval '48 hours', 5)), '48 h: believed');
  select * into o from public.orders where id = (select (v ->> 'id')::uuid from r where k = 'b48+');
  perform pg_temp.eq((o.accepted_at, o.biz_day), (now(), public.biz_day(now(), 5)), '48 h and 1 µs: now');
  select * into o from public.orders where id = (select (v ->> 'id')::uuid from r where k = 'b5');
  perform pg_temp.eq(o.accepted_at, now() + interval '5 minutes', '5 min ahead: believed');
  select * into o from public.orders where id = (select (v ->> 'id')::uuid from r where k = 'b5+');
  perform pg_temp.eq(o.accepted_at, now(), '5 min and 1 µs ahead: now');
  for o in select * from public.orders where id in (select (v ->> 'id')::uuid from r where k in ('far', 'future', 'none')) loop
    perform pg_temp.eq((o.accepted_at, o.biz_day), (now(), public.biz_day(now(), 5)), 'forged or none: now');
  end loop;
  perform pg_temp.eq((select count(*) from public.orders where id in (select (v ->> 'id')::uuid from r where k in ('far', 'future', 'none'))),
                     3::bigint, 'three stored');
end;
$$;

-- a retry with another time gets the first answer and changes nothing
select pg_temp.act('testkiosk');
do $$
declare
  v_id uuid := (select (v ->> 'id')::uuid from r where k = 'past1');
  a    jsonb := pg_temp.place_at(now(), v_id);
begin
  perform pg_temp.eq(a, (select v from r where k = 'past1'), 'retry: the first answer');
end;
$$;
select pg_temp.act('owner');
do $$
begin
  perform pg_temp.eq((select accepted_at from public.orders where id = (select (v ->> 'id')::uuid from r where k = 'past1')),
                     now() - interval '25 hours', 'retry: accepted_at kept');
end;
$$;

-- 3. Old clients -------------------------------------------------------------------------------------

select pg_temp.act('testkiosk');
do $$
declare
  v_line  jsonb := jsonb_build_array(pg_temp.line('latte', 450));
  v_price int := (select price from public.product_sizes where id = pg_temp.size_id('latte', 450));
begin
  insert into r values ('six', public.place_order(p_id := gen_random_uuid(), p_lines := v_line, p_name := 'old',
    p_here := true, p_comment := null, p_expected_total := v_price));
  insert into r values ('seven', public.place_order(p_id := gen_random_uuid(), p_lines := v_line, p_name := 'old',
    p_here := true, p_comment := null, p_expected_total := v_price, p_kiosk_no := 9));
end;
$$;

select pg_temp.act('owner');
do $$
declare
  o public.orders;
begin
  for o in select * from public.orders where id in (select (v ->> 'id')::uuid from r where k in ('six', 'seven')) loop
    perform pg_temp.eq((o.accepted_at, o.biz_day), (now(), public.biz_day(now(), 5)), 'old kiosk: accepted now');
  end loop;
  perform pg_temp.eq((select count(*) from public.orders where id in (select (v ->> 'id')::uuid from r where k in ('six', 'seven'))),
                     2::bigint, 'old kiosk: both stored');
  perform pg_temp.eq((select kiosk_no from public.orders where id = (select (v ->> 'id')::uuid from r where k = 'seven')), 9, 'kiosk_no');
  -- one place_order: a second overload would be PGRST203 for every call
  perform pg_temp.eq((select count(*) from pg_proc where proname = 'place_order' and pronamespace = 'public'::regnamespace),
                     1::bigint, 'one place_order');
  perform pg_temp.eq(has_function_privilege('anon', 'public.place_order(uuid, jsonb, text, boolean, text, int, int, timestamptz)', 'execute'),
                     false, 'anon cannot place');
  perform pg_temp.eq(has_function_privilege('authenticated', 'public.acceptance_time(timestamptz, timestamptz)', 'execute'),
                     false, 'acceptance_time is internal');
  -- every order has its moment (earlier rows: their arrival)
  perform pg_temp.eq((select count(*) from public.orders where accepted_at is null), 0::bigint, 'no order without accepted_at');
end;
$$;

-- only the kiosk places orders, with the new argument too
select pg_temp.act('barista');
select pg_temp.refused(format('select pg_temp.place_at(%L)', now()), '42501', 'forbidden', 'barista place_order');

-- 4. «Пломбир» in English ------------------------------------------------------------------------------

select pg_temp.eq((select (name, description) from public.products where id = 'shake-plombir'),
                  ('{"ru":"Пломбир","kk":"Пломбир","en":"Ice cream"}'::jsonb,
                   '{"ru":"Молочный коктейль с пломбиром","kk":"Пломбир қосылған сүт коктейлі","en":"Milkshake with vanilla ice cream"}'::jsonb),
                  'plombir in English');

-- 5. Closed dates --------------------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  v_days  jsonb := (select jsonb_agg('{"mode": "open", "from": 480, "to": 1320}'::jsonb) from generate_series(1, 7));
  v_today text := to_char((now() at time zone 'UTC')::date, 'YYYY-MM-DD');
  v_yest  text := to_char((now() at time zone 'UTC')::date - 1, 'YYYY-MM-DD');
  v_past  text := to_char((now() at time zone 'UTC')::date - 2, 'YYYY-MM-DD');
  v_next  text := to_char((now() at time zone 'UTC')::date + 3, 'YYYY-MM-DD');
  v_since bigint := (select coalesce(max(id), 0) from public.admin_events);
  bad     jsonb;
begin
  -- the day before yesterday drops off; yesterday (ops_tick still reads it for yesterday's summary), today and later
  -- stay, in order
  perform public.set_hours(jsonb_build_object('days', v_days, 'closed', jsonb_build_array(v_past, v_yest, v_today, v_next)));
  perform pg_temp.eq((select value from public.settings where key = 'hours'),
                     jsonb_build_object('days', v_days, 'closed', jsonb_build_array(v_yest, v_today, v_next)), 'closed stored, past dropped');
  perform pg_temp.eq((select after from public.admin_events where id > v_since and kind = 'hours'),
                     jsonb_build_object('days', v_days, 'closed', jsonb_build_array(v_yest, v_today, v_next)), 'closed journalled');
  -- an old cached admin saves without the key: the dates stay
  perform public.set_hours(jsonb_build_object('days', v_days));
  perform pg_temp.eq((select value -> 'closed' from public.settings where key = 'hours'), jsonb_build_array(v_yest, v_today, v_next),
                     'old admin keeps closed dates');
  -- an empty list clears them; nothing of the key is stored
  perform public.set_hours(jsonb_build_object('days', v_days, 'closed', '[]'::jsonb));
  perform pg_temp.eq((select value from public.settings where key = 'hours'), jsonb_build_object('days', v_days), 'closed cleared');
  -- only past dates: nothing stored
  perform public.set_hours(jsonb_build_object('days', v_days, 'closed', jsonb_build_array(v_past)));
  perform pg_temp.eq((select value ? 'closed' from public.settings where key = 'hours'), false, 'only past dates: none stored');
  foreach bad in array array['"2030-01-01"'::jsonb, 'null', '["2030-01-02", "2030-01-01"]', '["2030-01-01", "2030-01-01"]',
                              '["2030-02-29"]', '["2030-1-01"]', '[20300101]',
                              (select jsonb_agg(to_char(date '2030-01-01' + i, 'YYYY-MM-DD')) from generate_series(0, 60) as i)] loop
    perform pg_temp.refused(format('select public.set_hours(%L)', jsonb_build_object('days', v_days, 'closed', bad)),
                            '22023', 'invalid_input: hours', 'set_hours closed ' || left(bad::text, 40));
  end loop;
end;
$$;

-- the morning after a closed date the owner saves the schedule: yesterday's date stays, so the next tick still sends no
-- summary of it (pruned, its weekday would say open and a 0-order «Итоги дня» would go out)
do $$
declare
  v_days jsonb := (select jsonb_agg('{"mode": "open", "from": 480, "to": 1320}'::jsonb) from generate_series(1, 7));
  v_day  date := (now() at time zone 'UTC')::date;
begin
  perform pg_temp.act('admin');
  perform public.set_hours(jsonb_build_object('days', v_days, 'closed', jsonb_build_array(to_char(v_day - 1, 'YYYY-MM-DD'))));
  perform public.set_hours(jsonb_build_object('days', v_days));
  perform public.set_hours(jsonb_build_object('days', v_days, 'closed', jsonb_build_array(to_char(v_day - 1, 'YYYY-MM-DD'))));
  perform pg_temp.act('owner');
  delete from public.orders where biz_day = v_day - 1;
  delete from public.ops_state where key = 'summary';
  insert into public.ops_state (key, value, at) values ('summary', jsonb_build_object('day', v_day - 2), now());
  perform pg_temp.eq((select coalesce(array_agg(m ->> 'key'), '{}') from jsonb_array_elements(
                        public.ops_tick(p_now := now(), p_dry := true, p_device := 'no-such-kiosk') -> 'messages') as m
                      where m ->> 'key' = 'summary' and m ->> 'text' like '%' || to_char(v_day - 1, 'DD.MM') || '%'), '{}'::text[], 'schedule saved the day after a closed date: no summary of it');
  update public.settings set value = jsonb_build_object('days', v_days) where key = 'hours';
  perform pg_temp.eq((select count(*) from jsonb_array_elements(
                        public.ops_tick(p_now := now(), p_dry := true, p_device := 'no-such-kiosk') -> 'messages') as m
                      where m ->> 'key' = 'summary' and m ->> 'text' like '%' || to_char(v_day - 1, 'DD.MM') || '%'), 1::bigint, 'the same without the date: the summary (the test bites)');
end;
$$;

-- the opening alert and the day summary on a closed date (Wednesday 2030-01-09) with Mon–Sun 08:00–22:00
select pg_temp.act('owner');
create function pg_temp.closed_tick(p_now timestamptz) returns jsonb
language sql
as $$ select public.ops_tick(p_now := p_now, p_dry := true, p_device := 'no-such-kiosk',
                             p_hours := jsonb_build_object('days', (select jsonb_agg('{"mode": "open", "from": 480, "to": 1320}'::jsonb)
                                                                       from generate_series(1, 7)), 'closed', '["2030-01-09"]'::jsonb)) -> 'messages' $$;
create function pg_temp.keys(p_messages jsonb) returns text[]
language sql
immutable
as $$ select coalesce(array_agg(m ->> 'key' order by n), '{}') from jsonb_array_elements(p_messages) with ordinality as t(m, n) $$;

do $$
begin
  delete from public.ops_state where key in ('opening', 'summary');
  insert into public.ops_state (key, value, at) values ('summary', '{"day": "2030-01-08"}', now()), ('opening', '{"day": "2030-01-08"}', now());
  update public.products set available = false where id = 'red-arrow';
  -- Wednesday, closed: no opening alert at 12:00, no summary of the day after 22:00
  perform pg_temp.eq(pg_temp.keys(pg_temp.closed_tick('2030-01-09T12:00:00+05:00')), '{}'::text[], 'closed date: no opening');
  perform pg_temp.eq(pg_temp.keys(pg_temp.closed_tick('2030-01-09T23:00:00+05:00')), '{}'::text[], 'closed date: no summary at night');
  -- Thursday: the opening alert; Wednesday's summary only with orders
  update public.ops_state set value = '{"day": "2030-01-08"}' where key = 'summary';
  perform pg_temp.eq(pg_temp.keys(pg_temp.closed_tick('2030-01-10T12:00:00+05:00')), array['opening'], 'day after: opening, no summary');
  insert into public.orders (id, biz_day, number, here, total, accepted_at) values (gen_random_uuid(), '2030-01-09', 1, true, 500, '2030-01-09T12:00:00+05:00');
  perform pg_temp.eq(pg_temp.keys(pg_temp.closed_tick('2030-01-10T12:00:00+05:00')), array['opening', 'summary'],
                     'day after: the closed day''s summary when it had orders');
  -- the same schedule without the closed date: Wednesday opens as usual
  perform pg_temp.eq(public.hours_open(jsonb_build_object('days', (select jsonb_agg('{"mode": "open", "from": 480, "to": 1320}'::jsonb)
                       from generate_series(1, 7))), null, '2030-01-09T12:00:00+05:00'), true, 'without the date: open');
  -- hours_day_span runs as the caller of hours_open / next_opening, like hours_span
  perform pg_temp.eq(has_function_privilege('authenticated', 'public.hours_day_span(jsonb, date)', 'execute'), true,
                     'hours_day_span callable');
end;
$$;

-- 6. The outside watchdog ---------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  bad    text;
  v_since bigint := (select coalesce(max(id), 0) from public.admin_events);
  v_url  text := 'https://hc-ping.com/0f6b1c2a-3d4e-4f50-8a6b-7c8d9e0f1a2b';
begin
  perform pg_temp.eq(public.healthcheck_url(), null::text, 'none at first');
  foreach bad in array array['http://hc-ping.com/abc', 'https://hc-ping.com/', 'https://hc-ping.com.evil.io/abc',
                             'https://evil.io/hc-ping.com/abc', 'https://hc-ping.com/abc?x=1', 'https://hc-ping.com/a/b/c',
                             'https://hc-ping.com/a b', 'https://healthchecks.io/abc',
                             'https://hc-ping.com/' || repeat('a', 181)] loop
    perform pg_temp.refused(format('select public.set_healthcheck_url(%L)', bad), '22023', 'invalid_input: url', 'url ' || left(bad, 40));
  end loop;
  perform public.set_healthcheck_url('  ' || v_url || ' ');
  perform pg_temp.eq(public.healthcheck_url(), v_url, 'saved, trimmed');
  perform public.set_healthcheck_url(v_url);   -- the same again: nothing to journal
  perform public.set_healthcheck_url('https://hc-ping.com/AbC_12-x/kiosk-cron');
  perform pg_temp.eq(public.healthcheck_url(), 'https://hc-ping.com/AbC_12-x/kiosk-cron', 'ping key and slug');
  perform public.set_healthcheck_url('https://hc-ping.com/' || repeat('a', 180));
  perform public.set_healthcheck_url(null);
  perform pg_temp.eq(public.healthcheck_url(), null::text, 'cleared by null');
  perform public.set_healthcheck_url(v_url);
  perform public.set_healthcheck_url('');
  perform pg_temp.eq(public.healthcheck_url(), null::text, 'cleared by empty');
  perform public.set_healthcheck_url('');      -- already none: nothing to journal
  -- the journal says only whether a URL was set: the barista reads admin_events too
  perform pg_temp.eq((select jsonb_agg(jsonb_build_array(actor = pg_temp.uid('admin'), ref, before, after) order by id)
                        from public.admin_events where id > v_since and kind = 'healthcheck'),
                     '[[true, "healthcheck_url", false, true], [true, "healthcheck_url", true, true],
                       [true, "healthcheck_url", true, true], [true, "healthcheck_url", true, false],
                       [true, "healthcheck_url", false, true], [true, "healthcheck_url", true, false]]'::jsonb, 'journal');
  perform pg_temp.refused('select url from public.healthcheck', '42501', 'permission denied for table healthcheck', 'admin reads the table');
end;
$$;

do $$
declare
  v_role text;
begin
  foreach v_role in array array['barista', 'kiosk', 'testkiosk'] loop
    perform pg_temp.act(v_role);
    perform pg_temp.refused('select public.set_healthcheck_url('''')', '42501', 'forbidden', v_role || ' set_healthcheck_url');
    perform pg_temp.refused('select public.healthcheck_url()', '42501', 'forbidden', v_role || ' healthcheck_url');
    perform pg_temp.refused('select url from public.healthcheck', '42501', 'permission denied for table healthcheck', v_role || ' reads the table');
  end loop;
  perform pg_temp.act('anon');
  perform pg_temp.refused('select public.healthcheck_url()', '42501', 'permission denied for function healthcheck_url', 'anon healthcheck_url');
  perform pg_temp.refused('select public.set_healthcheck_url('''')', '42501', 'permission denied for function set_healthcheck_url',
                          'anon set_healthcheck_url');
end;
$$;

-- ops_tick pings (as pg_cron runs it: the owner)
select pg_temp.act('owner');
create function pg_temp.pings() returns bigint
language sql
as $$ select count(*) from net.http_request_queue where method = 'GET' $$;

do $$
declare
  v_url  text := 'https://hc-ping.com/0f6b1c2a-3d4e-4f50-8a6b-7c8d9e0f1a2b';
  v_tick jsonb;
begin
  delete from public.healthcheck;
  delete from net.http_request_queue;
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq(pg_temp.pings(), 0::bigint, 'no URL: no ping');

  insert into public.healthcheck (url) values (v_url);
  perform public.ops_tick(p_now := now(), p_dry := true);
  perform pg_temp.eq(pg_temp.pings(), 0::bigint, 'dry run: no ping');
  perform public.ops_tick(p_now := now());
  perform pg_temp.eq((select jsonb_agg(jsonb_build_array(url, body) order by id) from net.http_request_queue where method = 'GET'),
                     jsonb_build_array(jsonb_build_array(v_url, null)), 'one GET to the URL');

  -- pg_net failing: the tick goes on and still records its state
  create or replace function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}',
                                          timeout_milliseconds int default 5000) returns bigint
  language plpgsql as $f$ begin raise exception 'pg_net is down'; end; $f$;
  insert into public.ops_state (key, value, at) values ('refused:db-check', '{}', now() - interval '3 days');
  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq(v_tick ? 'messages', true, 'failing ping: the tick answers');
  perform pg_temp.eq(pg_temp.pings(), 1::bigint, 'failing ping: nothing queued');
  perform pg_temp.eq(exists (select 1 from public.ops_state where key = 'refused:db-check'), false, 'failing ping: the tick did its work');

  -- pg_net missing altogether
  drop function net.http_get(text, jsonb, jsonb, int);
  insert into public.ops_state (key, value, at) values ('refused:db-check', '{}', now() - interval '3 days');
  v_tick := public.ops_tick(p_now := now());
  perform pg_temp.eq(v_tick ? 'messages', true, 'no pg_net: the tick answers');
  perform pg_temp.eq(exists (select 1 from public.ops_state where key = 'refused:db-check'), false, 'no pg_net: the tick did its work');
end;
$$;

\echo pilot.sql: all checks passed
rollback;
