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
