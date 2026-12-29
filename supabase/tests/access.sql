-- Roles and read access on a throwaway database, one transaction rolled back:
--
--   1. the kiosk reads the menu and settings but no order, event, journal or device; the barista and the admin read them
--   2. anon reads nothing
--   3. nobody writes a table directly: RLS on every public table, no write privilege for the API roles, and a direct
--      write is refused
--   4. every public function anon may execute is a deliberate one (none), and authenticated reaches no internal helper

begin;
\ir _helpers.psql

-- one row in every table the roles read, so an empty answer means refused, not empty
insert into public.orders (id, biz_day, number, here, total) values ('00000000-0000-4000-8000-000000000001', '2000-01-01', -1, true, 0);
insert into public.order_items (order_id, product_id, size_id, qty, unit_price, title, mods)
values ('00000000-0000-4000-8000-000000000001', 'latte', pg_temp.size_id('latte', 350), 1, 1290, 'Латте', '[]');
insert into public.order_events (order_id, from_status, to_status) values ('00000000-0000-4000-8000-000000000001', 'unpaid', 'done');
insert into public.kiosk_events (kind, detail) values ('send_failed', '{}');
insert into public.admin_events (kind, ref) values ('pause', 'kiosk_paused');
insert into public.devices (id, kind, last_seen) values ('db-check', 'kiosk', now());
insert into public.day_counters (biz_day, last) values ('2000-01-01', 1);
insert into public.ops_state (key) values ('db-check');
insert into public.staff_attempts (kiosk_user, fails, last) values (pg_temp.uid('kiosk'), 1, now());
insert into public.product_discounts (product_id, pct, mode) values ('latte', 10, 'always');

-- rows each caller sees, per table; -1 = refused by privilege
create function pg_temp.visible() returns jsonb
language plpgsql
as $$
declare
  t text;
  n bigint;
  out jsonb := '{}';
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1 loop
    begin
      execute format('select count(*) from public.%I', t) into n;
    exception when insufficient_privilege then
      n := -1;
    end;
    out := out || jsonb_build_object(t, n);
  end loop;
  return out;
end;
$$;

-- 1, 2. Reads -------------------------------------------------------------------------------------

do $$
declare
  v_all  jsonb := pg_temp.visible();
  v_menu text[] := array['categories', 'modifier_groups', 'modifiers', 'product_discounts', 'product_modifier_groups',
                         'product_sizes', 'products', 'settings'];
  v_staff text[] := array['admin_events', 'devices', 'kiosk_events', 'order_events', 'order_items', 'orders'];
  v_none text[] := array['day_counters'];
  v_closed text[] := array['healthcheck', 'ops_state', 'staff_attempts', 'staff_pin', 'tg_messages'];
  v_role text;
  v_seen jsonb;
  t text;
begin
  -- every table is in one list, so a new table needs a decision here
  perform pg_temp.eq((select array_agg(k order by k) from jsonb_object_keys(v_all) k),
                     (select array_agg(x order by x) from unnest(v_menu || v_staff || v_none || v_closed) x), 'tables');
  foreach t in array v_menu || v_staff || v_none loop
    perform pg_temp.eq((v_all ->> t)::bigint > 0, true, t || ' has rows for this check');
  end loop;

  foreach v_role in array array['kiosk', 'barista', 'admin', 'anon'] loop
    perform pg_temp.act(v_role);
    v_seen := pg_temp.visible();
    perform pg_temp.act('owner');
    foreach t in array v_menu loop
      perform pg_temp.eq((v_seen ->> t)::bigint, case when v_role = 'anon' then 0 else (v_all ->> t)::bigint end, v_role || ' reads ' || t);
    end loop;
    foreach t in array v_staff loop
      perform pg_temp.eq((v_seen ->> t)::bigint, case when v_role in ('barista', 'admin') then (v_all ->> t)::bigint else 0 end,
                         v_role || ' reads ' || t);
    end loop;
    foreach t in array v_none loop
      perform pg_temp.eq((v_seen ->> t)::bigint, 0::bigint, v_role || ' reads ' || t);
    end loop;
    foreach t in array v_closed loop
      perform pg_temp.eq((v_seen ->> t)::bigint, -1::bigint, v_role || ' reads ' || t);
    end loop;
  end loop;
end;
$$;

-- a signed-in user without a role in app_metadata reads nothing either
select set_config('request.jwt.claims', '{"sub": "aaaaaaaa-0000-4000-8000-000000000009", "role": "authenticated"}', true);
select set_config('role', 'authenticated', true);
select pg_temp.eq((select count(*) from public.products), 0::bigint, 'no role reads products');
select pg_temp.act('owner');

-- 3. Writes ----------------------------------------------------------------------------------------

do $$
declare
  t text;
  v_role text;
  v_priv text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    perform pg_temp.eq((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), true, t || ' RLS');
    foreach v_role in array array['anon', 'authenticated'] loop
      foreach v_priv in array array['insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
        perform pg_temp.eq(has_table_privilege(v_role, 'public.' || t, v_priv), false, format('%s %s %s', v_role, v_priv, t));
      end loop;
    end loop;
  end loop;
  perform pg_temp.eq((select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
                        and (has_sequence_privilege('anon', c.oid, 'usage') or has_sequence_privilege('authenticated', c.oid, 'usage'))),
                     0::bigint, 'sequences');
end;
$$;

select pg_temp.act('admin');
select pg_temp.refused('update public.settings set value = ''true'' where key = ''kiosk_paused''', '42501',
                       'permission denied for table settings', 'admin updates settings');
select pg_temp.refused('insert into public.orders (id, biz_day, number, here, total) values (gen_random_uuid(), now(), 1, true, 0)',
                       '42501', 'permission denied for table orders', 'admin inserts an order');
select pg_temp.act('kiosk');
select pg_temp.refused('delete from public.products', '42501', 'permission denied for table products', 'kiosk deletes products');
select pg_temp.act('anon');
select pg_temp.refused('update public.products set available = false', '42501', 'permission denied for table products', 'anon updates products');

-- 4. Functions ------------------------------------------------------------------------------------

-- What each API role may execute in public, by name. A new RPC needs a decision here.
select pg_temp.act('owner');
do $$
declare
  v_anon text[] := (select coalesce(array_agg(distinct p.proname::text order by p.proname::text), '{}') from pg_proc p
                     where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute'));
  v_auth text[] := (select array_agg(distinct p.proname::text order by p.proname::text) from pg_proc p
                     where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute'));
begin
  perform pg_temp.eq(v_anon, '{}'::text[], 'anon executes');
  -- hours_valid, hours_span, hours_day_span, iso_time, override_kind: pure helpers of hours_open / next_opening, which run as the caller; rule_pct of discount_pct
  perform pg_temp.eq(v_auth, array['app_role', 'biz_day', 'cancel_order', 'cancelled_orders', 'discount_pct', 'discounted', 'healthcheck_url', 'heartbeat', 'hours_day_span', 'hours_open', 'hours_span',
    'hours_valid', 'iso_time', 'log_kiosk_event', 'move_product', 'next_opening', 'override_kind', 'place_order', 'rule_pct', 'save_modifier', 'save_product', 'server_now', 'set_archived', 'set_available',
    'set_discount', 'set_group_max', 'set_healthcheck_url', 'set_hours', 'set_override', 'set_paused', 'set_price', 'set_shop_discount', 'set_splash', 'set_staff_pin',
    'set_telegram_chat', 'set_theme', 'staff_cancel_order', 'staff_pin_local', 'staff_set_available', 'staff_set_override', 'tg_test'], 'authenticated executes');
end;
$$;

\echo access.sql: all checks passed
rollback;
