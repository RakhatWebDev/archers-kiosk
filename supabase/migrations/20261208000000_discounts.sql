-- Discounts: one rule per drink (all its sizes), set by the admin, applied by place_order at the moment each cart
-- line was priced (p_lines[i].priced_at), plus the 'not_accepted' kiosk event and a fixed-offset business day.
--
-- The rule lives in exactly two places that must stay equal: public.discounted() / public.discount_pct() here and
-- discounted() / isActive() in src/discount.ts. src/discount.vectors.json holds the cases both are checked against
-- (vitest for TS, scripts/db-check.ts for SQL).
--
-- Almaty is a fixed 5 hours ahead of UTC (no DST since 2024). Local time is always (ts at time zone 'UTC') + interval '5 hours':
-- a POSIX zone string with an offset reads its sign the other way round, and the tzdata name depends on the
-- server's tzdata version. Days are Monday = 0 (isodow - 1).
--
-- Backward compatibility: an old cached kiosk sends lines without priced_at; it is charged full price, which is what
-- it showed. A new kiosk on the old database (before this file is applied) works too: the old place_order ignores
-- the extra line key and the kiosk reads a missing product_discounts table as «no discounts».

-- Table ---------------------------------------------------------------------------------------------

create table public.product_discounts (
  product_id text primary key references public.products (id),
  enabled    boolean not null default true,
  pct        smallint not null check (pct between 1 and 90),
  mode       text not null check (mode in ('always', 'schedule')),
  days       smallint[] not null default '{}'
             check (days <@ '{0,1,2,3,4,5,6}' and (mode = 'always' or cardinality(days) > 0)),
  from_min   smallint not null default 1200 check (from_min between 0 and 1439),
  to_min     smallint not null default 1320 check (to_min between 0 and 1439),
  updated_at timestamptz not null default now(),
  -- over midnight only up to 05:00, the business-day turn («Пт 22:00–02:00» runs into Saturday's small hours)
  check (mode = 'always' or (from_min <> to_min and (from_min < to_min or to_min <= 300)))
);

alter table public.product_discounts enable row level security;
create policy "roles read" on public.product_discounts for select to authenticated
  using ((select public.app_role()) in ('kiosk', 'barista', 'admin'));

-- Supabase's default privileges would grant writes to the API roles: reads only, writes go through set_discount.
-- Not in the realtime publication: the kiosk re-reads the menu every 5 minutes and on every return to the splash.
revoke all on public.product_discounts from anon, authenticated;
grant select on public.product_discounts to anon, authenticated;

-- Journals ------------------------------------------------------------------------------------------

alter table public.admin_events drop constraint admin_events_kind_check,
  add constraint admin_events_kind_check check (kind in ('price', 'available', 'pause', 'discount'));

-- not_accepted: a Show that timed out or was reset without «Бариста: принято» (counted by the admin report).
alter table public.kiosk_events drop constraint kiosk_events_kind_check,
  add constraint kiosk_events_kind_check
  check (kind in ('send_failed', 'offline_screen', 'price_changed', 'unavailable', 'not_accepted'));

-- Same signature and body as in 20261201123724_ops.sql, plus 'not_accepted'. CREATE OR REPLACE keeps the grants.
create or replace function public.log_kiosk_event(p_kind text, p_order uuid, p_detail jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('send_failed', 'offline_screen', 'price_changed', 'unavailable', 'not_accepted') then
    raise exception 'invalid_input: kind' using errcode = '22023';
  end if;
  -- the kiosk stands in a public place: one event stays small
  if octet_length(p_detail::text) > 2000 then
    raise exception 'invalid_input: detail' using errcode = '22023';
  end if;

  insert into public.kiosk_events (kiosk_user, kind, order_id, detail)
  values (auth.uid(), p_kind, p_order, p_detail);
end;
$$;

-- Orders --------------------------------------------------------------------------------------------

-- price_mismatch: the server's sum differed from the kiosk's; the order keeps the kiosk's total (paid at the till).
alter table public.orders add column price_mismatch boolean not null default false;
-- base_price: the size price before the discount (null for rows from before this migration).
alter table public.order_items add column base_price int;
alter table public.order_items add column discount_pct smallint not null default 0;

-- The rule ------------------------------------------------------------------------------------------

-- One cup's size price after the discount, rounded DOWN to 10 ₸ (in the guest's favour). Integer division on a price
-- >= 0, so it equals Math.floor in src/discount.ts. pct outside 1..90 means no discount.
create function public.discounted(p_price int, p_pct int) returns int
language sql
immutable
set search_path = ''
as $$ select case when p_pct between 1 and 90 then (p_price * (100 - p_pct)) / 1000 * 10 else p_price end $$;

-- The drink's discount % at a moment, 0 when it has none then. For a window over midnight the day is the day it
-- starts: «Пт 22:00–02:00» is still on at 01:59 on Saturday.
create function public.discount_pct(p_product text, p_at timestamptz) returns int
language plpgsql
stable
set search_path = ''
as $$
declare
  v_rule public.product_discounts;
  v_l    timestamp;
  v_dow  smallint;
  v_min  int;
begin
  select * into v_rule from public.product_discounts where product_id = p_product;
  if not found or not v_rule.enabled or p_at is null then
    return 0;
  end if;
  if v_rule.mode = 'always' then
    return v_rule.pct;
  end if;
  v_l := (p_at at time zone 'UTC') + interval '5 hours';
  v_dow := (extract(isodow from v_l)::int - 1)::smallint;
  v_min := extract(hour from v_l)::int * 60 + extract(minute from v_l)::int;
  if v_rule.from_min < v_rule.to_min then
    if v_dow = any(v_rule.days) and v_min >= v_rule.from_min and v_min < v_rule.to_min then
      return v_rule.pct;
    end if;
  elsif (v_dow = any(v_rule.days) and v_min >= v_rule.from_min)
     or (((v_dow + 6) % 7)::smallint = any(v_rule.days) and v_min < v_rule.to_min) then
    return v_rule.pct;
  end if;
  return 0;
end;
$$;

-- The Almaty business day of a moment: before cutoff_hour (05:00) it still belongs to the previous date.
-- Replaces the 'Asia/Almaty' version: a fixed offset does not depend on the server's tzdata.
create or replace function public.biz_day(ts timestamptz, cutoff_hour int) returns date
language sql
immutable
set search_path = ''
as $$ select ((ts at time zone 'UTC') + interval '5 hours' - make_interval(hours => cutoff_hour))::date $$;

-- set_discount ---------------------------------------------------------------------------------------

-- p_rule = {on, pct, mode, days, from, to} (from/to in minutes since Almaty midnight, days 0 = Monday), or null to
-- remove the discount of every listed drink. One admin_events row per drink, before/after in the same shape.
create function public.set_discount(p_product_ids text[], p_rule jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     text;
  v_on     boolean;
  v_pct    smallint;
  v_mode   text;
  v_days   smallint[];
  v_from   smallint;
  v_to     smallint;
  v_before jsonb;
  v_after  jsonb;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Ids: 1-100 distinct ids of existing drinks.
  if p_product_ids is null or coalesce(cardinality(p_product_ids), 0) not between 1 and 100
     or array_position(p_product_ids, null) is not null
     or (select count(distinct x) from unnest(p_product_ids) as x) <> cardinality(p_product_ids) then
    raise exception 'invalid_input: product_ids' using errcode = '22023';
  end if;
  if (select count(*) from public.products where id = any(p_product_ids)) <> cardinality(p_product_ids) then
    raise exception 'invalid_input: product_ids' using errcode = '22023';
  end if;

  -- The rule: strict JSON types, guarded casts (a bad value is 22023, never 22P02).
  if p_rule is not null and jsonb_typeof(p_rule) <> 'null' then
    if jsonb_typeof(p_rule) <> 'object' then
      raise exception 'invalid_input: rule' using errcode = '22023';
    end if;
    if jsonb_typeof(p_rule -> 'on') is distinct from 'boolean' then
      raise exception 'invalid_input: on' using errcode = '22023';
    end if;
    v_on := (p_rule ->> 'on')::boolean;

    v_pct := case when jsonb_typeof(p_rule -> 'pct') = 'number' and p_rule ->> 'pct' ~ '^\d{1,2}$'
                  then (p_rule ->> 'pct')::smallint end;
    if v_pct is null or v_pct not between 1 and 90 then
      raise exception 'invalid_input: pct' using errcode = '22023';
    end if;

    v_mode := case when jsonb_typeof(p_rule -> 'mode') = 'string' then p_rule ->> 'mode' end;
    if v_mode is null or v_mode not in ('always', 'schedule') then
      raise exception 'invalid_input: mode' using errcode = '22023';
    end if;

    if jsonb_typeof(p_rule -> 'days') is distinct from 'array'
       or exists (select 1 from jsonb_array_elements(p_rule -> 'days') as e
                  where jsonb_typeof(e) <> 'number' or e::text !~ '^[0-6]$')
       or (select count(distinct e) from jsonb_array_elements(p_rule -> 'days') as e)
          <> jsonb_array_length(p_rule -> 'days') then
      raise exception 'invalid_input: days' using errcode = '22023';
    end if;
    v_days := array(select (e::text)::smallint from jsonb_array_elements(p_rule -> 'days') as e order by 1);
    if v_mode = 'schedule' and cardinality(v_days) = 0 then
      raise exception 'invalid_input: days' using errcode = '22023';
    end if;

    v_from := case when jsonb_typeof(p_rule -> 'from') = 'number' and p_rule ->> 'from' ~ '^\d{1,4}$'
                   then (p_rule ->> 'from')::smallint end;
    v_to := case when jsonb_typeof(p_rule -> 'to') = 'number' and p_rule ->> 'to' ~ '^\d{1,4}$'
                 then (p_rule ->> 'to')::smallint end;
    if v_from is null or v_to is null or v_from not between 0 and 1439 or v_to not between 0 and 1439 then
      raise exception 'invalid_input: time' using errcode = '22023';
    end if;
    -- over midnight only up to 05:00 (to <= 300)
    if v_mode = 'schedule' and (v_from = v_to or (v_from > v_to and v_to > 300)) then
      raise exception 'invalid_input: time' using errcode = '22023';
    end if;

    v_after := jsonb_build_object('on', v_on, 'pct', v_pct, 'mode', v_mode, 'days', to_jsonb(v_days),
                                  'from', v_from, 'to', v_to);
  end if;

  foreach v_id in array p_product_ids loop
    v_before := (select jsonb_build_object('on', d.enabled, 'pct', d.pct, 'mode', d.mode, 'days', to_jsonb(d.days),
                                           'from', d.from_min, 'to', d.to_min)
                   from public.product_discounts d where d.product_id = v_id);
    if v_after is null then
      delete from public.product_discounts where product_id = v_id;
    else
      insert into public.product_discounts as d (product_id, enabled, pct, mode, days, from_min, to_min, updated_at)
      values (v_id, v_on, v_pct, v_mode, v_days, v_from, v_to, now())
      on conflict (product_id) do update
        set enabled = excluded.enabled, pct = excluded.pct, mode = excluded.mode, days = excluded.days,
            from_min = excluded.from_min, to_min = excluded.to_min, updated_at = excluded.updated_at;
    end if;
    insert into public.admin_events (actor, kind, ref, before, after)
    values (auth.uid(), 'discount', 'product:' || v_id, v_before, v_after);
  end loop;
end;
$$;

-- place_order ---------------------------------------------------------------------------------------

-- The IDENTICAL 6-argument signature (no new parameter, so no PGRST203 overload), and the body of
-- 20261201131044_review_fixes.sql (both advisory locks, the rate limit, the guarded casts) with:
--   * per line, priced_at (when the key is there) → the discount % of that moment, clamped to the last 24 h
--     (+5 min of clock skew); a line without the key (an old cached kiosk) gets no discount;
--   * unit price = discounted(size price, pct) + modifiers at full price; base_price and discount_pct stored;
--   * a total that differs from a NEW kiosk's (any line has priced_at) is stored with the kiosk's total and
--     price_mismatch: the guest already paid that at the till. Old kiosks keep the 'price_changed' answer.
-- CREATE OR REPLACE keeps the existing grants (anon revoked, authenticated granted).
create or replace function public.place_order(
  p_id uuid,
  p_lines jsonb,
  p_name text,
  p_here boolean,
  p_comment text,
  p_expected_total int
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

  -- Idempotency comes first, so a retry of an accepted order succeeds even while paused or rate limited.
  select * into v_order from public.orders where id = p_id;
  if found then
    return jsonb_build_object('status', 'ok', 'id', v_order.id, 'number', v_order.number,
                              'total', v_order.total, 'biz_day', v_order.biz_day);
  end if;

  if (select value::boolean from public.settings where key = 'kiosk_paused') then
    return jsonb_build_object('status', 'paused');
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

    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name_ru', m.name ->> 'ru', 'price', m.price)
                              order by m.sort), '[]'),
           coalesce(sum(m.price), 0),
           count(*),
           v_off_mods || coalesce(array_agg(m.id) filter (where not m.available), '{}')
      into v_mods, v_mods_price, v_mods_found, v_off_mods
      from public.modifiers m
      join public.product_modifier_groups g on g.group_id = m.group_id and g.product_id = v_product.id
     where m.id = any(v_mod_ids);
    -- Equal only if every element is a distinct modifier of this drink's groups (no unknown, null or repeat).
    if v_mods_found <> cardinality(v_mod_ids) then
      raise exception 'invalid_input: modifier at lines[%]', v_i using errcode = '22023';
    end if;
    if exists (select 1 from public.modifiers m join public.modifier_groups mg on mg.id = m.group_id
               where m.id = any(v_mod_ids)
               group by mg.id, mg.max_select having count(*) > mg.max_select) then
      raise exception 'invalid_input: too many modifiers in a group at lines[%]', v_i using errcode = '22023';
    end if;

    if not v_product.available then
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

  -- Availability, then price: an unavailable order is never stored ------------------------------
  if cardinality(v_off_products) > 0 or cardinality(v_off_mods) > 0 then
    return jsonb_build_object('status', 'unavailable',
      'product_ids', to_jsonb(array(select distinct unnest(v_off_products))),
      'modifier_ids', to_jsonb(array(select distinct unnest(v_off_mods))));
  end if;

  if v_total is distinct from p_expected_total then
    if v_priced and p_expected_total between 0 and 100000000 then
      v_mismatch := true;   -- a new kiosk: keep the order at the kiosk's total, flagged and logged below
    else
      return jsonb_build_object('status', 'price_changed', 'total', v_total, 'lines', v_prices);
    end if;
  end if;
  v_stored := case when v_mismatch then p_expected_total else v_total end;

  -- Number and insert ------------------------------------------------------------------------------
  v_day := public.biz_day(now(), (select value::int from public.settings where key = 'day_cutoff_hour'));

  -- The counter row stays locked until commit: concurrent orders get consecutive numbers, and a failed
  -- insert rolls the increment back, so there are no gaps.
  insert into public.day_counters as c (biz_day, last) values (v_day, 1)
    on conflict (biz_day) do update set last = c.last + 1
    returning c.last into v_number;

  insert into public.orders (id, biz_day, number, here, name, comment, total, kiosk_user, price_mismatch)
  values (p_id, v_day, v_number, p_here, p_name, p_comment, v_stored, auth.uid(), v_mismatch);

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

  return jsonb_build_object('status', 'ok', 'id', p_id, 'number', v_number, 'total', v_stored, 'biz_day', v_day)
         || case when v_mismatch then jsonb_build_object('mismatch', true) else '{}'::jsonb end;
end;
$$;

-- Privileges -------------------------------------------------------------------------------------

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
-- db-check calls the two pure functions as a signed-in user.
revoke execute on function
  public.set_discount(text[], jsonb),
  public.discounted(int, int),
  public.discount_pct(text, timestamptz)
  from public, anon;
grant execute on function
  public.set_discount(text[], jsonb),
  public.discounted(int, int),
  public.discount_pct(text, timestamptz)
  to authenticated;
