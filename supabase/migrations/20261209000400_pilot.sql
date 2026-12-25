-- Migration E (pilot polish). A new file: applied migrations (up to 20261209000300_quality.sql) are never edited.
--
-- 1. The business day of an order comes from the moment the kiosk accepted it («Бариста: принято», or «Принять» in
--    «Последние заказы»), not from its arrival: place_order takes p_accepted_at. A time outside [now() - 48 h,
--    now() + 5 min] (a wrong iPad clock, a forged call) is not believed: now() is used, as before. orders.accepted_at
--    stores the moment the day was taken from; created_at stays the arrival time (the rate limit counts by it).
--    So a late order (an outbox flushed after the day turned) can join a business day whose summary already went out:
--    ops_tick does not send that summary again.
-- 2. The milkshake «Пломбир» reads «Ice cream» in English («Plombir» means nothing to an English guest), its
--    description «Milkshake with vanilla ice cream». Only where the text is still the seed's: an owner's edit in the
--    menu editor stays. Russian and Kazakh are unchanged.
-- 3. Closed dates: the hours setting gains an optional `closed` list of business days (YYYY-MM-DD, at most 60, sorted,
--    unique) when the coffee shop does not open, whatever their weekday says. hours_valid, hours_open, next_opening
--    and ops_tick (the opening alert follows hours_open; the day summary of a closed date is sent only when it had
--    orders, as for a weekday off) honour it. Same names and signatures: no new setting.
-- 4. The outside watchdog: an admin sets a healthchecks.io ping URL (set_healthcheck_url, https://hc-ping.com/… only);
--    every ops_tick that runs to its end pings it with a GET through pg_net. If Supabase or its cron stops, the pings
--    stop and healthchecks.io alerts the Telegram group. The URL lives in its own closed table (not in settings, which
--    every role reads: whoever holds it can keep the check green); the admin reads it through healthcheck_url().
--    A failing ping (pg_net missing, a bad answer) never fails the tick.
--
-- Backward compatibility: an old cached kiosk ignores the key (its validateHours reads only days). An old cached
-- admin saves hours without the key: set_hours keeps the stored closed dates then. A kiosk of this build against a
-- database without this migration simply has no closed dates (the old set_hours drops the key; the admin hides the
-- list, src/admin/Settings.tsx).
--
-- Backward compatibility: an old cached kiosk calls place_order with 6 or 7 named arguments; they resolve to the new
-- function through the defaults and get today's behaviour (accepted = now()). A kiosk of this build against a database
-- without this migration gets PGRST202 for p_accepted_at and sends the order again without it (src/outbox.ts).

-- orders.accepted_at --------------------------------------------------------------------------------

-- Every row has it: earlier orders were dated by their arrival, so that is their moment.
alter table public.orders add column accepted_at timestamptz;
update public.orders set accepted_at = created_at where accepted_at is null;
alter table public.orders alter column accepted_at set default now(), alter column accepted_at set not null;

-- The moment an order's business day is taken from: p_at when within [p_now - 48 h, p_now + 5 min] (bounds included),
-- else p_now. Twin of acceptanceTime() in src/discount.ts (shared vectors: src/discount.vectors.json acceptanceTime).
create function public.acceptance_time(p_at timestamptz, p_now timestamptz) returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select case when p_at between p_now - interval '48 hours' and p_now + interval '5 minutes' then p_at else p_now end
$$;
-- an internal helper of place_order (security definer): no API role calls it
revoke execute on function public.acceptance_time(timestamptz, timestamptz) from public, anon, authenticated;

-- place_order ---------------------------------------------------------------------------------------

-- The body of 20261209000000_menu_editor.sql with p_accepted_at (above). Dropped first, as that migration did for
-- p_kiosk_no: an 8th parameter beside the 7-argument function would be an overload PostgREST cannot choose between
-- (PGRST203).
drop function public.place_order(uuid, jsonb, text, boolean, text, int, int);

create function public.place_order(
  p_id uuid,
  p_lines jsonb,
  p_name text,
  p_here boolean,
  p_comment text,
  p_expected_total int,
  p_kiosk_no int default null,
  p_accepted_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line         jsonb;
  v_i            int;
  v_product      public.products;
  v_size         public.product_sizes;
  v_size_id      bigint;
  v_qty          int;
  v_mod_ids      text[];
  v_mods         jsonb;
  v_mods_price   int;
  v_mods_found   int;
  v_unit         int;
  v_total        int := 0;
  v_prices       jsonb := '[]';
  v_items        jsonb := '[]';
  v_off_products text[] := '{}';
  v_off_mods     text[] := '{}';
  v_order        public.orders;
  v_day          date;
  v_number       int;
  v_at           timestamptz;
  v_pct          int;
  v_priced       boolean := false;
  v_mismatch     boolean := false;
  v_stored       int;
  v_accepted     timestamptz := public.acceptance_time(p_accepted_at, now());
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'invalid_input: id' using errcode = '22023';
  end if;

  -- A double tap sends one id twice at once: the second call waits here, then finds the first one's order
  -- instead of taking a second number or hitting the primary key.
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));

  -- Idempotency comes first, so a retry of an accepted order succeeds even while rate limited.
  select * into v_order from public.orders where id = p_id;
  if found then
    return jsonb_build_object('status', 'ok', 'id', v_order.id, 'number', v_order.number,
                              'total', v_order.total, 'biz_day', v_order.biz_day);
  end if;

  -- One call of this kiosk user at a time from here to commit: the count below then sees every order of
  -- the calls before it, so parallel sends cannot all pass the limit.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 1));

  if (select count(*) from public.orders
      where kiosk_user = auth.uid() and created_at > now() - interval '1 minute')
     >= (select value::int from public.settings where key = 'max_orders_per_min') then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  -- Shape and limits ------------------------------------------------------------------------------
  if p_here is null then
    raise exception 'invalid_input: here' using errcode = '22023';
  end if;
  if char_length(p_name) > 24 then
    raise exception 'invalid_input: name' using errcode = '22023';
  end if;
  if char_length(p_comment) > 80 then
    raise exception 'invalid_input: comment' using errcode = '22023';
  end if;
  if coalesce(jsonb_array_length(case when jsonb_typeof(p_lines) = 'array' then p_lines end), 0)
     not between 1 and 30 then
    raise exception 'invalid_input: lines' using errcode = '22023';
  end if;

  for v_line, v_i in select e, n - 1 from jsonb_array_elements(p_lines) with ordinality as t(e, n) loop
    select * into v_product from public.products where id = v_line ->> 'product_id';
    if not found then
      raise exception 'invalid_input: product at lines[%]', v_i using errcode = '22023';
    end if;

    -- Guarded casts never fail, so a non-integer becomes null and gets 22023 rather than 22P02.
    v_size_id := case when jsonb_typeof(v_line -> 'size_id') = 'number' and v_line ->> 'size_id' ~ '^\d{1,18}$'
                      then (v_line ->> 'size_id')::bigint end;
    select * into v_size from public.product_sizes where id = v_size_id and product_id = v_product.id;
    if not found then
      raise exception 'invalid_input: size at lines[%]', v_i using errcode = '22023';
    end if;

    v_qty := case when jsonb_typeof(v_line -> 'qty') = 'number' and v_line ->> 'qty' ~ '^\d{1,2}$'
                  then (v_line ->> 'qty')::int end;
    if v_qty is null or v_qty not between 1 and 20 then
      raise exception 'invalid_input: qty at lines[%]', v_i using errcode = '22023';
    end if;

    if jsonb_typeof(v_line -> 'modifier_ids') is distinct from 'array' then
      raise exception 'invalid_input: modifier at lines[%]', v_i using errcode = '22023';
    end if;
    v_mod_ids := array(select jsonb_array_elements_text(v_line -> 'modifier_ids'));

    -- An add-on outside this drink's groups, or over its group's max, means the menu changed after the kiosk read it
    -- (save_product, save_modifier, set_group_max): kept and noted like an off add-on, never refused.
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name_ru', x.name ->> 'ru', 'price', x.price)
                              order by x.sort), '[]'),
           coalesce(sum(x.price), 0),
           count(*),
           v_off_mods || coalesce(array_agg(x.id) filter (where x.off), '{}')
      into v_mods, v_mods_price, v_mods_found, v_off_mods
      from (select m.id, m.name, m.price, m.sort,
                   not m.available or m.archived
                   or not exists (select 1 from public.product_modifier_groups g
                                  where g.group_id = m.group_id and g.product_id = v_product.id)
                   or count(*) over (partition by m.group_id) > mg.max_select as off
              from public.modifiers m
              join public.modifier_groups mg on mg.id = m.group_id
             where m.id = any(v_mod_ids)) x;
    -- Equal only if every element is a distinct known modifier (no unknown, null or repeat).
    if v_mods_found <> cardinality(v_mod_ids) then
      raise exception 'invalid_input: modifier at lines[%]', v_i using errcode = '22023';
    end if;

    if not v_product.available or v_product.archived or v_size.archived then
      v_off_products := v_off_products || v_product.id;
    end if;

    -- The discount of the moment the kiosk priced the line (the grace rule: a discount in the cart is kept after
    -- its window ends). An unparsable time is now(); the clamp bounds how old a recovered order may be.
    if v_line ? 'priced_at' then
      v_priced := true;
      begin
        v_at := (v_line ->> 'priced_at')::timestamptz;
      exception when others then
        v_at := now();
      end;
      v_at := least(greatest(coalesce(v_at, now()), now() - interval '24 hours'), now() + interval '5 minutes');
      v_pct := public.discount_pct(v_product.id, v_at);
    else
      v_pct := 0;
    end if;

    v_unit := public.discounted(v_size.price, v_pct) + v_mods_price;
    v_total := v_total + v_unit * v_qty;
    v_prices := v_prices || jsonb_build_object('index', v_i, 'unit_price', v_unit);
    v_items := v_items || jsonb_build_object('product_id', v_product.id, 'size_id', v_size.id, 'qty', v_qty,
                                             'unit_price', v_unit, 'title', v_product.ticket_name,
                                             'size_ml', v_size.ml, 'mods', v_mods,
                                             'base_price', v_size.price, 'discount_pct', v_pct);
  end loop;

  if v_total is distinct from p_expected_total then
    if v_priced and p_expected_total between 0 and 100000000 then
      v_mismatch := true;   -- a new kiosk: keep the order at the kiosk's total, flagged and logged below
    else
      return jsonb_build_object('status', 'price_changed', 'total', v_total, 'lines', v_prices);
    end if;
  end if;
  v_stored := case when v_mismatch then p_expected_total else v_total end;

  -- Number and insert ------------------------------------------------------------------------------
  -- The business day of the moment the kiosk accepted the order, not of its arrival: an order accepted offline at
  -- 04:50 and sent at 06:00 belongs to the day before. The number is the next one of that day.
  v_day := public.biz_day(v_accepted, (select value::int from public.settings where key = 'day_cutoff_hour'));

  -- The counter row stays locked until commit: concurrent orders get consecutive numbers, and a failed
  -- insert rolls the increment back, so there are no gaps.
  insert into public.day_counters as c (biz_day, last) values (v_day, 1)
    on conflict (biz_day) do update set last = c.last + 1
    returning c.last into v_number;

  insert into public.orders (id, biz_day, number, here, name, comment, total, kiosk_user, price_mismatch, kiosk_no,
                             accepted_at)
  values (p_id, v_day, v_number, p_here, p_name, p_comment, v_stored, auth.uid(), v_mismatch,
          case when p_kiosk_no between 1 and 9999 then p_kiosk_no end, v_accepted);

  insert into public.order_items (order_id, product_id, size_id, qty, unit_price, title, size_ml, mods,
                                  base_price, discount_pct)
  select p_id, e ->> 'product_id', (e ->> 'size_id')::bigint, (e ->> 'qty')::int, (e ->> 'unit_price')::int,
         e ->> 'title', (e ->> 'size_ml')::int, e -> 'mods', (e ->> 'base_price')::int, (e ->> 'discount_pct')::smallint
    from jsonb_array_elements(v_items) with ordinality as t(e, n)
   order by n;

  if v_mismatch then
    insert into public.kiosk_events (kiosk_user, kind, order_id, detail)
    values (auth.uid(), 'price_changed', p_id,
            jsonb_build_object('server', v_total, 'kiosk', p_expected_total, 'kept', true));
  end if;
  if cardinality(v_off_products) > 0 or cardinality(v_off_mods) > 0 then
    insert into public.kiosk_events (kiosk_user, kind, order_id, detail)
    values (auth.uid(), 'unavailable', p_id,
            jsonb_build_object('product_ids', to_jsonb(array(select distinct unnest(v_off_products) order by 1)),
                               'modifier_ids', to_jsonb(array(select distinct unnest(v_off_mods) order by 1)),
                               'kept', true));
  end if;

  return jsonb_build_object('status', 'ok', 'id', p_id, 'number', v_number, 'total', v_stored, 'biz_day', v_day)
         || case when v_mismatch then jsonb_build_object('mismatch', true) else '{}'::jsonb end;
end;
$$;

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function public.place_order(uuid, jsonb, text, boolean, text, int, int, timestamptz) from public, anon;
grant execute on function public.place_order(uuid, jsonb, text, boolean, text, int, int, timestamptz) to authenticated;

-- «Пломбир» in English ------------------------------------------------------------------------------

update public.products set name = jsonb_set(name, '{en}', '"Ice cream"')
 where id = 'shake-plombir' and name ->> 'en' = 'Plombir';
update public.products set description = jsonb_set(description, '{en}', '"Milkshake with vanilla ice cream"')
 where id = 'shake-plombir' and description ->> 'en' = 'Milkshake with creamy plombir ice cream';

-- Closed dates ---------------------------------------------------------------------------------------

-- validateHours().ok in src/hours.ts: the body of 20261209000100_hours_ops.sql plus the optional `closed` list. CREATE
-- OR REPLACE keeps its privileges (hours_open and next_opening run as the caller).
create or replace function public.hours_valid(p jsonb) returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_day  jsonb;
  v_from numeric;
  v_to   numeric;
  v_c    jsonb;
  v_y    int;
  v_m    int;
  v_d    int;
  v_last int;
  v_prev text;
begin
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p -> 'days') is distinct from 'array'
     or jsonb_array_length(p -> 'days') <> 7 then
    return false;
  end if;
  for v_day in select e from jsonb_array_elements(p -> 'days') as t(e) loop
    if jsonb_typeof(v_day) <> 'object' or jsonb_typeof(v_day -> 'mode') is distinct from 'string' then
      return false;
    end if;
    continue when v_day ->> 'mode' in ('closed', '24h');
    if v_day ->> 'mode' <> 'open' or jsonb_typeof(v_day -> 'from') is distinct from 'number'
       or jsonb_typeof(v_day -> 'to') is distinct from 'number' then
      return false;
    end if;
    v_from := (v_day ->> 'from')::numeric;
    v_to := (v_day ->> 'to')::numeric;
    if v_from <> trunc(v_from) or v_to <> trunc(v_to) or v_from < 300 or v_from >= 1440
       or not ((v_to > v_from and v_to <= 1440) or (v_to >= 0 and v_to <= 300)) then
      return false;
    end if;
  end loop;
  -- closed: optional; when present, at most 60 dates that exist, YYYY-MM-DD, each after the one before
  if p ? 'closed' then
    if jsonb_typeof(p -> 'closed') <> 'array' or jsonb_array_length(p -> 'closed') > 60 then
      return false;
    end if;
    for v_c in select e from jsonb_array_elements(p -> 'closed') as t(e) loop
      if jsonb_typeof(v_c) <> 'string' or (v_c #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        return false;
      end if;
      v_y := substr(v_c #>> '{}', 1, 4)::int;
      v_m := substr(v_c #>> '{}', 6, 2)::int;
      v_d := substr(v_c #>> '{}', 9, 2)::int;
      v_last := case when v_m = 2 then case when (v_y % 4 = 0 and v_y % 100 <> 0) or v_y % 400 = 0 then 29 else 28 end
                     when v_m in (4, 6, 9, 11) then 30 else 31 end;
      -- the same fixed-width form, so text order is date order
      if v_y < 1 or v_m < 1 or v_m > 12 or v_d < 1 or v_d > v_last or (v_c #>> '{}') <= v_prev collate "C" then
        return false;
      end if;
      v_prev := v_c #>> '{}';
    end loop;
  end if;
  return true;
end;
$$;

-- The open interval of business day p_day (from its 05:00) under valid hours, in business-day minutes; null when its
-- weekday is a day off or it is a closed date. daySpan() in src/hours.ts.
create function public.hours_day_span(p_hours jsonb, p_day date) returns int[]
language sql
stable
set search_path = ''
as $$
  select case when coalesce((p_hours -> 'closed') ? to_char(p_day, 'YYYY-MM-DD'), false) then null
              else public.hours_span(p_hours -> 'days' -> (extract(isodow from p_day)::int - 1)) end
$$;

-- Like hours_span: a pure helper of hours_open / next_opening, which run as the caller (the kiosk, the admin).
-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function public.hours_day_span(jsonb, date) from public, anon;
grant execute on function public.hours_day_span(jsonb, date) to authenticated;

-- isOpen() in src/hours.ts: the body of 20261209000100_hours_ops.sql, with closed dates.
create or replace function public.hours_open(p_hours jsonb, p_override jsonb, p_at timestamptz) returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_kind  text := public.override_kind(p_override, p_at);
  v_local timestamp := (p_at at time zone 'UTC') + interval '5 hours';
  v_day   date := (v_local - interval '5 hours')::date;
  v_l     int := floor(extract(epoch from v_local - v_day::timestamp) / 60);
  v_span  int[];
begin
  if p_at is null then
    return null;
  end if;
  if v_kind is not null then
    return v_kind = 'open_until';
  end if;
  if not public.hours_valid(p_hours) then
    return true;
  end if;
  v_span := public.hours_day_span(p_hours, v_day);
  return v_span is not null and v_span[1] <= v_l and v_l < v_span[2];
end;
$$;

-- nextOpening() in src/hours.ts: the body of 20261209000100_hours_ops.sql, with closed dates. A weekly schedule
-- repeats, so today's rule plus the next 7 days hold every opening there is; each closed date can take away one
-- week's, so it looks 7 days further for each.
create or replace function public.next_opening(p_hours jsonb, p_at timestamptz) returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_day  date := (p_at at time zone 'UTC')::date;   -- the business day: its 05:00 Almaty is 00:00 UTC
  v_span int[];
  v_prev int[];
  v_when timestamptz;
begin
  if p_at is null or not public.hours_valid(p_hours) then
    return null;
  end if;
  for k in 0..7 * (1 + coalesce(jsonb_array_length(p_hours -> 'closed'), 0)) loop
    v_span := public.hours_day_span(p_hours, v_day + k);
    continue when v_span is null;
    -- opening right at 05:00 is no opening when the day before runs to 05:00
    v_prev := public.hours_day_span(p_hours, v_day + k - 1);
    continue when v_span[1] = 300 and v_prev[2] is not distinct from 1740;
    v_when := ((v_day + k)::timestamp + make_interval(mins => v_span[1]) - interval '5 hours') at time zone 'UTC';
    if v_when > p_at then
      return v_when;
    end if;
  end loop;
  return null;
end;
$$;

-- set_hours: the body of 20261209000100_hours_ops.sql, storing {days, closed}. closed: dates before yesterday's business
-- day drop off (yesterday's stays: ops_tick reads it while yesterday's summary is due, and next_opening for a day
-- running to 05:00); without the key (an old cached admin) the stored dates stay; an empty list is not stored, so a
-- schedule without closed dates reads as before. CREATE OR REPLACE keeps its privileges (authenticated, admin inside).
create or replace function public.set_hours(p_hours jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_closed jsonb;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not coalesce(public.hours_valid(p_hours), false) then
    raise exception 'invalid_input: hours' using errcode = '22023';
  end if;

  select value into v_before from public.settings where key = 'hours' for update;
  v_closed := case when p_hours ? 'closed' then p_hours -> 'closed'
                   when public.hours_valid(v_before) and v_before ? 'closed' then v_before -> 'closed'
                   else '[]' end;
  select coalesce(jsonb_agg(e order by n), '[]') into v_closed
    from jsonb_array_elements(v_closed) with ordinality as t(e, n)
   where (e #>> '{}') >= to_char((now() at time zone 'UTC')::date - 1, 'YYYY-MM-DD') collate "C";

  -- a closed or 24h day keeps its whole-minute from/to, so the form can bring the times back
  v_after := jsonb_build_object('days', (
    select jsonb_agg(jsonb_build_object('mode', e ->> 'mode',
             'from', case when jsonb_typeof(e -> 'from') = 'number' and (e ->> 'from')::numeric between 0 and 1440
                               and (e ->> 'from')::numeric = trunc((e ->> 'from')::numeric)
                          then (e ->> 'from')::numeric::int else 0 end,
             'to', case when jsonb_typeof(e -> 'to') = 'number' and (e ->> 'to')::numeric between 0 and 1440
                             and (e ->> 'to')::numeric = trunc((e ->> 'to')::numeric)
                        then (e ->> 'to')::numeric::int else 0 end) order by n)
      from jsonb_array_elements(p_hours -> 'days') with ordinality as t(e, n)))
    || case when jsonb_array_length(v_closed) > 0 then jsonb_build_object('closed', v_closed) else '{}' end;

  update public.settings set value = v_after where key = 'hours';
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'hours', 'hours', v_before, v_after);
end;
$$;

-- The outside watchdog ------------------------------------------------------------------------------

-- At most one row: the ping URL of the healthchecks.io check; no row = no ping. Same rule as healthcheckUrlOk() in
-- src/adminMath.ts.
create table public.healthcheck (
  id  boolean primary key default true check (id),
  url text not null check (url ~ '^https://hc-ping\.com/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)?$' and length(url) <= 200)
);
-- No policies and no grants: only the functions below (as their owner) and the service role touch it.
alter table public.healthcheck enable row level security;
revoke all on public.healthcheck from anon, authenticated;

-- p_url: the check's ping URL; null or '' removes it. Journaled as whether a URL is set (the barista reads the
-- journal); saving the same URL again journals nothing.
create function public.set_healthcheck_url(p_url text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url    text := nullif(btrim(p_url), '');
  v_before text;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_url !~ '^https://hc-ping\.com/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)?$' or length(v_url) > 200 then
    raise exception 'invalid_input: url' using errcode = '22023';
  end if;

  select url into v_before from public.healthcheck for update;
  if v_before is not distinct from v_url then
    return;
  end if;
  delete from public.healthcheck;
  if v_url is not null then
    insert into public.healthcheck (url) values (v_url);
  end if;
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'healthcheck', 'healthcheck_url', to_jsonb(v_before is not null), to_jsonb(v_url is not null));
end;
$$;

-- The admin's «Настройки → Сторож»: the URL saved, or null.
create function public.healthcheck_url() returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select url from public.healthcheck);
end;
$$;

revoke execute on function public.set_healthcheck_url(text), public.healthcheck_url() from public, anon;
grant execute on function public.set_healthcheck_url(text), public.healthcheck_url() to authenticated;

alter table public.admin_events drop constraint admin_events_kind_check,
  add constraint admin_events_kind_check check (kind in ('price', 'available', 'pause', 'discount', 'product',
                                                         'modifier', 'group', 'hours', 'pin', 'telegram', 'healthcheck'));

-- ops_tick: the body of 20261209000300_quality.sql; the day summary reads a day's rule through hours_day_span, so a
-- closed date counts as a day off (its summary only when it had orders). The opening alert follows hours_open. At its
-- end (not in a dry run) the healthcheck ping.
create or replace function public.ops_tick(
  p_now timestamptz default now(),
  p_dry boolean default false,
  p_device text default 'kiosk-1',
  p_hours jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_test     boolean := p_dry and p_hours is not null;
  v_hours    jsonb := case when v_test then p_hours else (select value from public.settings where key = 'hours') end;
  v_override jsonb := case when not v_test then (select value from public.settings where key = 'hours_override') end;
  v_paused   boolean := not v_test and coalesce((select value from public.settings where key = 'kiosk_paused') = 'true', false);
  v_open     boolean := not v_paused and public.hours_open(v_hours, v_override, p_now);
  -- open 15 minutes ago too: the alert needs 15 minutes of silence inside opening hours
  v_open_15  boolean := v_open and public.hours_open(v_hours, v_override, p_now - interval '15 minutes');
  v_local    timestamp := (p_now at time zone 'UTC') + interval '5 hours';
  v_day      date := (v_local - interval '5 hours')::date;
  v_l        int := floor(extract(epoch from v_local - v_day::timestamp) / 60);
  v_dev      public.devices;
  v_state    jsonb;
  v_last_day date;
  v_span     int[];
  v_off      text;
  v_msgs     jsonb := '[]';
  v_set      jsonb := '{}';    -- ops_state rows to write, key → value (json null = delete)
  v_msg      jsonb;
  v_sent     jsonb;
  v_orders   int;
  v_total    bigint;
  v_ref      record;
  v_order    jsonb;
  -- refused-order alerts this tick may still send: 5 a tick, 20 a business day
  v_room     int := greatest(0, least(5, 20 - (select count(*) from public.ops_state
                                                 where key like 'refused:%' and value @> '{"alerted": true}'
                                                   and at >= v_day::timestamp at time zone 'UTC')));
  v_more     int := 0;
  v_ping     text;
begin
  -- a manual run and the cron run do not both send
  perform pg_advisory_xact_lock(hashtextextended('ops_tick', 0));
  select * into v_dev from public.devices where id = p_device;

  -- offline / online
  if v_dev.id is not null then
    v_state := (select value from public.ops_state where key = 'offline:' || p_device);
    if v_dev.last_seen < p_now - interval '15 minutes' then
      if v_open_15 and v_state is null then
        v_msgs := v_msgs || jsonb_build_object('key', 'offline', 'text',
          '⚠️ Киоск не на связи с ' || to_char((v_dev.last_seen at time zone 'UTC') + interval '5 hours', 'HH24:MI'));
        v_set := v_set || jsonb_build_object('offline:' || p_device, jsonb_build_object('since', v_dev.last_seen));
      end if;
    elsif v_state is not null then
      v_msgs := v_msgs || jsonb_build_object('key', 'online', 'text', '✅ Киоск снова на связи');
      v_set := v_set || jsonb_build_object('offline:' || p_device, null);
    end if;

    -- pending
    v_state := (select value from public.ops_state where key = 'pending:' || p_device);
    if v_dev.pending > 0 and v_dev.pending_since < p_now - interval '10 minutes' then
      if (v_state ->> 'since')::timestamptz is distinct from v_dev.pending_since then
        v_msgs := v_msgs || jsonb_build_object('key', 'pending', 'text', '⚠️ Неотправленные заказы: ' || v_dev.pending);
        v_set := v_set || jsonb_build_object('pending:' || p_device, jsonb_build_object('since', v_dev.pending_since));
      end if;
    elsif coalesce(v_dev.pending, 0) = 0 and v_state is not null then
      v_set := v_set || jsonb_build_object('pending:' || p_device, null);
    end if;
  end if;

  -- refused
  for v_ref in
    select e.order_id, min(e.at) as first_at
      from public.kiosk_events e
     where e.kind = 'send_failed' and e.order_id is not null
       and e.at >= p_now - interval '1 day' and e.at <= p_now
       and not exists (select 1 from public.orders o where o.id = e.order_id)
       and not exists (select 1 from public.ops_state s where s.key = 'refused:' || e.order_id)
     group by e.order_id
     order by min(e.at), e.order_id
  loop
    v_order := case when v_room > 0 or v_ref.first_at > p_now - interval '15 minutes'
                    then public.refused_order(v_ref.order_id) end;
    continue when v_order is null and v_ref.first_at > p_now - interval '15 minutes';
    if v_room > 0 then
      v_msgs := v_msgs || jsonb_build_object('key', 'refused', 'text', public.refused_text(v_order));
      v_set := v_set || jsonb_build_object('refused:' || v_ref.order_id,
                                           jsonb_build_object('at', v_ref.first_at, 'alerted', true));
      v_room := v_room - 1;
    else
      v_more := v_more + 1;
      v_set := v_set || jsonb_build_object('refused:' || v_ref.order_id, jsonb_build_object('at', v_ref.first_at));
    end if;
  end loop;
  if v_more > 0 then
    v_msgs := v_msgs || jsonb_build_object('key', 'refused_more', 'text',
      '⚠️ И ещё ' || v_more || case when v_more % 10 = 1 and v_more % 100 <> 11 then ' заказ не сохранён сервером'
                                   when v_more % 10 between 2 and 4 and v_more % 100 not between 12 and 14
                                     then ' заказа не сохранены сервером'
                                   else ' заказов не сохранены сервером' end);
  end if;

  -- opening
  v_last_day := (select (value ->> 'day')::date from public.ops_state where key = 'opening');
  if v_open and v_last_day is distinct from v_day then
    v_set := v_set || jsonb_build_object('opening', jsonb_build_object('day', v_day));
    select string_agg(n, ', ' order by g, s, i) into v_off from (
      select name ->> 'ru', 1, sort, id from public.products where not available and not archived
      union all
      select name ->> 'ru', 2, sort, id from public.modifiers where not available and not archived
    ) as x(n, g, s, i);
    if v_off is not null then
      v_msgs := v_msgs || jsonb_build_object('key', 'opening', 'text', '☕ Открылись. Сегодня нет: ' || v_off);
    end if;
  end if;

  -- summary
  v_last_day := (select (value ->> 'day')::date from public.ops_state where key = 'summary');
  if v_last_day is null or v_last_day < v_day - 1 then
    -- yesterday ran to 05:00 or was opened off schedule; a broken schedule counts as 24h; a closed date as a day off
    v_span := case when public.hours_valid(v_hours) then public.hours_day_span(v_hours, v_day - 1)
                   else array[300, 1740] end;
    if v_span is not null or exists (select 1 from public.orders where biz_day = v_day - 1) then
      v_msgs := v_msgs || jsonb_build_object('key', 'summary', 'text', public.day_summary(v_day - 1));
      v_set := v_set || jsonb_build_object('summary', public.summary_state(v_day - 1));
    end if;
  end if;
  if (v_last_day is null or v_last_day < v_day) and not v_open and public.hours_valid(v_hours) then
    v_span := public.hours_day_span(v_hours, v_day);
    if v_l >= v_span[2] then
      v_msgs := v_msgs || jsonb_build_object('key', 'summary', 'text', public.day_summary(v_day));
      v_set := v_set || jsonb_build_object('summary', public.summary_state(v_day));
    end if;
  end if;
  -- today's summary went out and orders of the day arrived since: once closed again, the corrected summary
  v_sent := (select value from public.ops_state where key = 'summary');
  if v_last_day = v_day and not v_open and v_sent ? 'orders' then
    select count(*), coalesce(sum(total), 0) into v_orders, v_total from public.orders where biz_day = v_day;
    if v_orders <> (v_sent ->> 'orders')::int or v_total <> (v_sent ->> 'total')::bigint then
      v_msgs := v_msgs || jsonb_build_object('key', 'summary_fix', 'text',
        regexp_replace(public.day_summary(v_day), '^([^\n]*)', '\1 (уточнено)'));
      v_set := v_set || jsonb_build_object('summary', public.summary_state(v_day));
    end if;
  end if;

  if not p_dry then
    -- earlier messages first; pg_net's answers for them came in after the tick that sent them
    begin
      perform public.tg_retry(p_now);
    exception when others then
      raise warning 'tg_retry: % %', sqlstate, sqlerrm;
    end;
    for v_msg in select e from jsonb_array_elements(v_msgs) as t(e) loop
      perform public.tg_send(v_msg ->> 'text');
    end loop;
    delete from public.ops_state where key in (select k from jsonb_each(v_set) as t(k, v) where jsonb_typeof(v) = 'null');
    insert into public.ops_state (key, value, at)
    select k, v, p_now from jsonb_each(v_set) as t(k, v) where jsonb_typeof(v) <> 'null'
    on conflict (key) do update set value = excluded.value, at = excluded.at;
    -- refused orders older than the 1-day window can never come back
    delete from public.ops_state where key like 'refused:%' and at < p_now - interval '2 days';
    -- the outside watchdog: only a tick that got this far pings (pg_net sends it after the commit; a tick that fails
    -- rolls the ping back, so healthchecks.io alerts). Its own failure is only a warning.
    begin
      v_ping := (select url from public.healthcheck);
      if v_ping is not null then
        perform net.http_get(url := v_ping, timeout_milliseconds := 10000);
      end if;
    exception when others then
      raise warning 'healthcheck ping: % %', sqlstate, sqlerrm;
    end;
  end if;
  return jsonb_build_object('messages', v_msgs);
end;
$$;
