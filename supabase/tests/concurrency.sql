-- place_order under overlapping calls, on a throwaway database. The calls go through dblink, each on its own
-- connection acting as a kiosk account of this file, so they commit: this file does not run in one rolled-back
-- transaction. It deletes its orders and puts the day counter back at the end (scripts/sql-test.ts drops the whole
-- database afterwards anyway). The psql variable dblink_auth (from scripts/sql-test.ts) holds the user and password.
--
--   1. five orders sent at once get distinct consecutive numbers
--   2. one id sent twice at once is stored once, both calls answered with it
--   3. the per-minute limit holds for overlapping calls; a retry of an accepted order still gets it back

create extension if not exists dblink;
\ir _helpers.psql

create temp table conf as
  select format('host=127.0.0.1 port=%s dbname=%s ', current_setting('port'), current_database()) || :'dblink_auth' as conninfo,
         (select last from public.day_counters where biz_day = public.biz_day(now(), 5)) as counter;

-- The calls, each on a fresh connection signed in as the kiosk account p_sub; all sent before any answer is read.
create function pg_temp.parallel(p_sub uuid, p_sql text[]) returns jsonb[]
language plpgsql
as $$
declare
  v_claims text := jsonb_build_object('sub', p_sub, 'role', 'authenticated', 'app_metadata', '{"role": "kiosk"}'::jsonb)::text;
  v_out    jsonb[] := '{}';
  v_r      jsonb;
begin
  for i in 1..cardinality(p_sql) loop
    perform dblink_connect('c' || i, (select conninfo from conf));
    perform dblink_exec('c' || i, format('set role authenticated; set request.jwt.claims = %L', v_claims));
  end loop;
  for i in 1..cardinality(p_sql) loop
    perform dblink_send_query('c' || i, p_sql[i]);
  end loop;
  for i in 1..cardinality(p_sql) loop
    select r into v_r from dblink_get_result('c' || i) as t(r jsonb);
    v_out := v_out || v_r;
    perform dblink_disconnect('c' || i);
  end loop;
  return v_out;
end;
$$;

create function pg_temp.call(p_lines jsonb, p_total int, p_id uuid default gen_random_uuid()) returns text
language sql
volatile
as $$ select format('select public.place_order(p_id := %L, p_lines := %L, p_name := ''db-check'', p_here := true, '
                    'p_comment := null, p_expected_total := %s)', p_id, p_lines, p_total) $$;

-- 1. Numbers ---------------------------------------------------------------------------------------

do $$
declare
  v_line jsonb := jsonb_build_array(pg_temp.line('latte', 350));
  v_rs   jsonb[] := pg_temp.parallel('bbbbbbbb-0000-4000-8000-000000000001',
                      array(select pg_temp.call(v_line, 1290) from generate_series(1, 5)));
  v_nums int[] := array(select (r ->> 'number')::int from unnest(v_rs) r order by 1);
begin
  perform pg_temp.eq(array(select r ->> 'status' from unnest(v_rs) r), array_fill('ok'::text, array[5]), 'statuses');
  perform pg_temp.eq(v_nums, array(select v_nums[1] + i from generate_series(0, 4) i), 'distinct consecutive numbers');
end;
$$;

-- 2. One id at once ------------------------------------------------------------------------------------

do $$
declare
  v_id   uuid := gen_random_uuid();
  v_call text := pg_temp.call(jsonb_build_array(pg_temp.line('latte', 350)), 1290, v_id);
  v_rs   jsonb[] := pg_temp.parallel('bbbbbbbb-0000-4000-8000-000000000002', array[v_call, v_call]);
begin
  perform pg_temp.eq((v_rs[1] ->> 'status', v_rs[2] ->> 'status', v_rs[2] -> 'number'), ('ok'::text, 'ok'::text, v_rs[1] -> 'number'),
                     'both sends');
  perform pg_temp.eq(pg_temp.stored(v_id), array[1, 1], 'stored rows');
end;
$$;

-- 3. Rate limit -------------------------------------------------------------------------------------

-- the launch limit, 6 a minute
select pg_temp.eq((select value from public.settings where key = 'max_orders_per_min'), '6'::jsonb, 'max_orders_per_min');

create temp table accepted as
  select r from unnest(pg_temp.parallel('bbbbbbbb-0000-4000-8000-000000000003',
                                        array[pg_temp.call(jsonb_build_array(pg_temp.line('latte', 350)), 1290)])) r;
-- out of the last minute, so exactly the full allowance is left
update public.orders set created_at = now() - interval '2 minutes' where kiosk_user = 'bbbbbbbb-0000-4000-8000-000000000003';

do $$
declare
  v_lines jsonb := (select jsonb_agg(pg_temp.line('latte', 450, '{m-oat,s-caramel}')) from generate_series(1, 30));
  v_ids   uuid[] := array(select gen_random_uuid() from generate_series(1, 10));
  -- 30-line orders, so the calls truly overlap inside the database
  v_rs    jsonb[] := pg_temp.parallel('bbbbbbbb-0000-4000-8000-000000000003',
                       array(select pg_temp.call(v_lines, 30 * 2230, id) from unnest(v_ids) id));
  v_first jsonb := (select r from accepted);
  v_limited int := (select min(n) from unnest(v_rs) with ordinality as t(r, n) where r ->> 'status' = 'rate_limited');
begin
  perform pg_temp.eq(array(select r ->> 'status' from unnest(v_rs) r order by 1),
                     array_fill('ok'::text, array[6]) || array_fill('rate_limited'::text, array[4]), 'statuses');
  perform pg_temp.eq(pg_temp.stored(v_ids[v_limited]), array[0, 0], 'stored rows when limited');
  -- a kiosk retrying an accepted order must still get it back
  perform pg_temp.eq(pg_temp.parallel('bbbbbbbb-0000-4000-8000-000000000003',
                       array[pg_temp.call(jsonb_build_array(pg_temp.line('latte', 350)), 1290, (v_first ->> 'id')::uuid)]),
                     array[v_first], 'retry while limited');
end;
$$;

-- Cleanup ---------------------------------------------------------------------------------------------

delete from public.orders where kiosk_user::text like 'bbbbbbbb-%';
delete from public.day_counters where biz_day = public.biz_day(now(), 5) and (select counter from conf) is null;
update public.day_counters set last = (select counter from conf) where biz_day = public.biz_day(now(), 5) and (select counter from conf) is not null;
drop extension dblink;

\echo concurrency.sql: all checks passed
