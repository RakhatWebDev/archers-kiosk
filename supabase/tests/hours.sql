-- Opening hours, the staff PIN and the Telegram chat setting (20261209000100_hours_ops.sql) on a throwaway database,
-- one transaction rolled back:
--
--   1. hours_open(), next_opening() and hours_valid() against src/hours.vectors.json (the TS tests' vectors), fed in by
--      scripts/sql-test.ts as the psql variable hours_vectors
--   2. set_hours validates, saves and journals; set_override validates, saves and journals; admin only
--   3. the PIN: set, wrong PINs counted, locked after 5, the staff RPCs, journal rows via pin, hashes closed
--   4. set_telegram_chat validates and journals; the Telegram RPCs are the admin's, ops_tick and tg_send nobody's

begin;
\ir _helpers.psql

create temp table v as select :'hours_vectors'::jsonb as d;
grant select on v to public;

create function pg_temp.journal(p_since bigint, p_kind text) returns jsonb
language sql
stable
security definer
as $$ select coalesce(jsonb_agg(jsonb_build_object('actor', actor, 'ref', ref, 'before', before, 'after', after) order by id), '[]')
        from public.admin_events where id > p_since and kind = p_kind $$;

create function pg_temp.setting(p_key text) returns jsonb
language sql
stable
security definer
as $$ select value from public.settings where key = p_key $$;

-- 1. Vectors ---------------------------------------------------------------------------------------

select pg_temp.act('testkiosk');
do $$
declare
  x jsonb;
  n int := 0;
begin
  -- PostgREST passes a JSON null argument as SQL NULL
  for x in select jsonb_array_elements(d -> 'open') from v loop
    perform pg_temp.eq(public.hours_open(p_hours := nullif(x -> 'hours', 'null'), p_override := nullif(x -> 'override', 'null'),
                                         p_at := (x ->> 'at')::timestamptz), (x ->> 'open')::boolean, x ->> 'name');
    n := n + 1;
  end loop;
  for x in select jsonb_array_elements(d -> 'next') from v loop
    perform pg_temp.eq(public.next_opening(p_hours := nullif(x -> 'hours', 'null'), p_at := (x ->> 'at')::timestamptz),
                       (x ->> 'next')::timestamptz, x ->> 'name');
    n := n + 1;
  end loop;
  for x in select jsonb_array_elements(d -> 'valid') from v loop
    perform pg_temp.eq(public.hours_valid(p := x -> 'hours'), (x ->> 'ok')::boolean, x ->> 'name');
    n := n + 1;
  end loop;
  perform pg_temp.eq(n > 0, true, 'vectors read');
end;
$$;

-- 2. set_hours, set_override -------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  v_since bigint := (select coalesce(max(id), 0) from public.admin_events);
  h24     jsonb := '{"mode": "24h", "from": 0, "to": 0}';
  bad     jsonb;
  v_week  jsonb := jsonb_build_object('days', jsonb_build_array('{"mode": "open", "from": 480, "to": 1320}'::jsonb,
                     '{"mode": "open", "from": 720, "to": 180}'::jsonb, '{"mode": "closed", "from": 0, "to": 0}'::jsonb,
                     h24, h24, h24, h24));
  v_found jsonb := pg_temp.setting('hours');
  v_rows  jsonb;
  v_until timestamptz := now() - interval '1 minute';
begin
  foreach bad in array array['[1]'::jsonb, jsonb_build_object('days', (select jsonb_agg(h24) from generate_series(1, 6))),
      jsonb_set(v_week, '{days,0}', '{"mode": "open", "from": 240, "to": 1320}'), jsonb_set(v_week, '{days,0}', '{"mode": "open", "from": 720, "to": 330}'),
      jsonb_set(v_week, '{days,0}', '{"mode": "open", "from": 480.5, "to": 1320}'), jsonb_set(v_week, '{days,0}', '{"mode": "open", "from": "08:00", "to": 1320}'),
      jsonb_set(v_week, '{days,0}', '{"mode": "sometimes", "from": 0, "to": 0}')] loop
    perform pg_temp.refused(format('select public.set_hours(%L)', bad), '22023', 'invalid_input: hours', 'set_hours ' || bad::text);
  end loop;
  perform pg_temp.refused('select public.set_hours(null)', '22023', 'invalid_input: hours', 'set_hours null');

  perform public.set_hours(v_week);
  perform pg_temp.eq(pg_temp.setting('hours'), v_week, 'hours saved');
  perform pg_temp.eq(pg_temp.journal(v_since, 'hours'),
                     jsonb_build_array(jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'hours', 'before', v_found, 'after', v_week)),
                     'hours journal');

  -- overrides
  v_since := (select max(id) from public.admin_events);
  perform pg_temp.refused('select public.set_override(''{"kind": "paused", "until": null}'')', '22023', 'invalid_input: override', 'kind paused');
  perform pg_temp.refused('select public.set_override(''[1]'')', '22023', 'invalid_input: override', 'override array');
  perform pg_temp.refused('select public.set_override(''{"kind": "open_until", "until": null}'')', '22023', 'invalid_input: until', 'open_until without until');
  perform pg_temp.refused('select public.set_override(''{"kind": "closed", "until": "tomorrow"}'')', '22023', 'invalid_input: until', 'until tomorrow');
  perform pg_temp.refused(format('select public.set_override(%L)', jsonb_build_object('kind', 'closed', 'until', now() + interval '9 days')),
                          '22023', 'invalid_input: until', 'closed 9 days');
  perform pg_temp.refused(format('select public.set_override(%L)', jsonb_build_object('kind', 'open_until', 'until', now() + interval '25 hours')),
                          '22023', 'invalid_input: until', 'open 25 hours');
  perform pg_temp.refused('select public.set_override(''{"kind": "closed", "until": "2030-01-07T10:00:00+05"}'')', '22023', 'invalid_input: until', 'until 2030');

  -- an until already passed: stored and journaled, the kiosk goes by the schedule
  perform public.set_override(jsonb_build_object('kind', 'closed', 'until', v_until));
  perform pg_temp.eq(((pg_temp.setting('hours_override') ->> 'until')::timestamptz, pg_temp.setting('hours_override') ->> 'kind'),
                     (v_until, 'closed'::text), 'stored override');
  perform public.set_override(jsonb_build_object('kind', 'closed', 'until', null));
  perform public.set_override(null);
  perform pg_temp.eq(pg_temp.setting('hours_override'), 'null'::jsonb, 'override cleared');
  v_rows := pg_temp.journal(v_since, 'hours');
  perform pg_temp.eq((select jsonb_agg(jsonb_build_array(e -> 'ref', e -> 'before' -> 'kind', e -> 'after' -> 'kind')) from jsonb_array_elements(v_rows) e),
                     '[["override", null, "closed"], ["override", "closed", "closed"], ["override", "closed", null]]'::jsonb, 'override journal');
  perform pg_temp.eq((v_rows -> 1 -> 'before' ->> 'until')::timestamptz, v_until, 'override journal before');
end;
$$;

do $$
declare
  v_role text;
begin
  foreach v_role in array array['barista', 'kiosk'] loop
    perform pg_temp.act(v_role);
    perform pg_temp.refused('select public.set_hours(''{"days": []}'')', '42501', 'forbidden', v_role || ' set_hours');
    perform pg_temp.refused('select public.set_override(null)', '42501', 'forbidden', v_role || ' set_override');
  end loop;
  perform pg_temp.act('anon');
  perform pg_temp.refused('select public.set_hours(''{"days": []}'')', '42501', 'permission denied for function set_hours', 'anon set_hours');
  perform pg_temp.refused('select public.set_override(null)', '42501', 'permission denied for function set_override', 'anon set_override');
end;
$$;

-- 3. PIN ------------------------------------------------------------------------------------------

select pg_temp.act('owner');   -- a security definer helper belongs to the superuser

create function pg_temp.stop(p_pin text, p_available boolean) returns jsonb
language sql
as $$ select public.staff_set_available(p_pin := p_pin, p_kind := 'product', p_id := 'red-arrow', p_available := p_available) $$;

create function pg_temp.available() returns boolean
language sql
stable
security definer
as $$ select available from public.products where id = 'red-arrow' $$;

select pg_temp.act('admin');
do $$
declare
  v_local jsonb := '{"salt": "ZGItY2hlY2stc2FsdA==", "iterations": 210000, "hash": "ZGItY2hlY2staGFzaC1ub3QtcmVhbA=="}';
  v_since bigint := (select coalesce(max(id), 0) from public.admin_events);
  v_pin   text;
begin
  foreach v_pin in array array['12', '1234567', 'abcd'] loop
    perform pg_temp.refused(format('select public.set_staff_pin(%L, %L)', v_pin, v_local), '22023', 'invalid_input: pin', 'pin ' || v_pin);
  end loop;
  perform pg_temp.refused(format('select public.set_staff_pin(''4321'', %L)', v_local || '{"iterations": 1000}'), '22023',
                          'invalid_input: local', 'local iterations');
  perform public.set_staff_pin(p_pin := '4321', p_local := v_local);
  perform pg_temp.eq(pg_temp.journal(v_since, 'pin'),
                     jsonb_build_array(jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'pin', 'before', null, 'after', null)), 'pin journal');
  -- the hashes are read only through staff_pin_local, by the kiosk
  perform pg_temp.refused('select bcrypt from public.staff_pin', '42501', 'permission denied for table staff_pin', 'admin reads staff_pin');
  perform pg_temp.refused('select public.staff_pin_local()', '42501', 'forbidden', 'admin staff_pin_local');
  perform pg_temp.act('owner');
  perform pg_temp.eq((select bcrypt <> '4321' and bcrypt like '$2a$08$%' from public.staff_pin), true, 'stored as bcrypt');
  perform pg_temp.act('testkiosk');
  perform pg_temp.eq(public.staff_pin_local(), v_local, 'staff_pin_local');
end;
$$;

select pg_temp.act('testkiosk');
do $$
declare
  v_since bigint := (select coalesce(max(id), 0) from public.admin_events);
  v_rows  jsonb;
begin
  for i in 1..4 loop
    perform pg_temp.eq(pg_temp.stop('0000', false), '{"status": "pin"}'::jsonb, 'wrong pin ' || i);
  end loop;
  perform pg_temp.eq(pg_temp.stop('0000', false), '{"status": "pin_locked"}'::jsonb, 'wrong pin 5');
  perform pg_temp.eq(pg_temp.stop('4321', false), '{"status": "pin_locked"}'::jsonb, 'right pin while locked');
  perform pg_temp.eq(pg_temp.available(), true, 'nothing changed by a refused pin');

  -- another kiosk account is not locked by this one
  perform pg_temp.act('kiosk');
  perform pg_temp.eq(pg_temp.stop('4321', true), '{"status": "ok"}'::jsonb, 'other kiosk');

  -- a minute without a wrong PIN ends the lock
  perform pg_temp.act('owner');
  update public.staff_attempts set last = now() - interval '61 seconds' where kiosk_user = pg_temp.uid('testkiosk');
  perform pg_temp.act('testkiosk');
  perform pg_temp.eq(pg_temp.stop('4321', false), '{"status": "ok"}'::jsonb, 'right pin');
  perform pg_temp.eq(pg_temp.available(), false, 'stop-listed by pin');
  perform pg_temp.eq(pg_temp.stop('4321', true), '{"status": "ok"}'::jsonb, 'back by pin');
  perform pg_temp.eq(public.staff_set_override(p_pin := '4321', p_override := jsonb_build_object('kind', 'closed', 'until', now() - interval '1 minute')),
                     '{"status": "ok"}'::jsonb, 'override by pin');
  perform pg_temp.eq(public.staff_set_override(p_pin := '0000', p_override := null), '{"status": "pin"}'::jsonb, 'override, wrong pin');
  perform pg_temp.eq(pg_temp.setting('hours_override') ->> 'kind', 'closed', 'a wrong pin changes nothing');
  perform pg_temp.eq(public.staff_set_override(p_pin := '4321', p_override := null), '{"status": "ok"}'::jsonb, 'cancel by pin');

  perform pg_temp.act('owner');
  v_rows := (select jsonb_agg(jsonb_build_array(kind, ref, after -> 'via', after -> 'available', after ->> 'kind') order by id)
               from public.admin_events where id > v_since and actor = pg_temp.uid('testkiosk'));
  perform pg_temp.eq(v_rows, '[["available", "product:red-arrow", "pin", false, null], ["available", "product:red-arrow", "pin", true, null],
                              ["hours", "override", "pin", null, "closed"], ["hours", "override", "pin", null, null]]'::jsonb, 'journal via pin');
end;
$$;

select pg_temp.act('barista');
select pg_temp.refused('select pg_temp.stop(''4321'', true)', '42501', 'forbidden', 'barista staff_set_available');
select pg_temp.refused('select public.staff_set_override(''4321'', null)', '42501', 'forbidden', 'barista staff_set_override');
select pg_temp.act('testkiosk');
select pg_temp.refused('select public.set_staff_pin(''4321'', ''{}'')', '42501', 'forbidden', 'kiosk set_staff_pin');
select pg_temp.act('anon');
select pg_temp.refused('select public.staff_pin_local()', '42501', 'permission denied for function staff_pin_local', 'anon staff_pin_local');
select pg_temp.refused('select public.staff_set_override(''4321'', null)', '42501', 'permission denied for function staff_set_override', 'anon staff_set_override');
select pg_temp.refused('select public.set_staff_pin(''4321'', ''{}'')', '42501', 'permission denied for function set_staff_pin', 'anon set_staff_pin');
select pg_temp.refused('select pg_temp.stop(''4321'', true)', '42501', 'permission denied for function staff_set_available', 'anon staff_set_available');

-- 4. Telegram ---------------------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  v_chat  text;
  v_since bigint := (select coalesce(max(id), 0) from public.admin_events);
begin
  foreach v_chat in array array['abc', '123', '-100123456789012345678'] loop
    perform pg_temp.refused(format('select public.set_telegram_chat(%L)', v_chat), '22023', 'invalid_input: chat', 'chat ' || v_chat);
  end loop;
  perform public.set_telegram_chat(' -1001234567890 ');
  perform pg_temp.eq(pg_temp.setting('telegram_chat_id'), '"-1001234567890"'::jsonb, 'chat saved');
  perform public.set_telegram_chat('');
  perform pg_temp.eq(pg_temp.setting('telegram_chat_id'), 'null'::jsonb, 'chat cleared');
  perform pg_temp.eq(pg_temp.journal(v_since, 'telegram'), jsonb_build_array(
    jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'telegram_chat_id', 'before', null, 'after', '-1001234567890'),
    jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'telegram_chat_id', 'before', '-1001234567890', 'after', null)), 'telegram journal');
  -- cron's alone (they run as their owner from pg_cron)
  perform pg_temp.refused('select public.ops_tick(p_dry := true)', '42501', 'permission denied for function ops_tick', 'admin ops_tick');
  perform pg_temp.refused('select public.tg_send(''db-check'')', '42501', 'permission denied for function tg_send', 'admin tg_send');
end;
$$;

do $$
declare
  v_role text;
begin
  foreach v_role in array array['barista', 'kiosk'] loop
    perform pg_temp.act(v_role);
    perform pg_temp.refused('select public.set_telegram_chat(''-1001234567890'')', '42501', 'forbidden', v_role || ' set_telegram_chat');
    perform pg_temp.refused('select public.tg_test()', '42501', 'forbidden', v_role || ' tg_test');
  end loop;
end;
$$;

\echo hours.sql: all checks passed
rollback;
