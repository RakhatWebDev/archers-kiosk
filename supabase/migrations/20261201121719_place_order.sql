-- biz_day() and place_order(): the only way an order enters the database.

-- The Almaty business day of a moment: before cutoff_hour (05:00) it still belongs to the previous date.
create function public.biz_day(ts timestamptz, cutoff_hour int) returns date
language sql
immutable
set search_path = ''
as $$ select ((ts at time zone 'Asia/Almaty') - make_interval(hours => cutoff_hour))::date $$;

revoke execute on function public.biz_day(timestamptz, int) from public, anon;
grant execute on function public.biz_day(timestamptz, int) to authenticated;

-- Rate limit lookup: this kiosk user's orders of the last minute.
create index on public.orders (kiosk_user, created_at);

-- p_lines: [{product_id text, size_id bigint, modifier_ids text[], qty int}], at most 30.
-- Returns {status: ok|price_changed|unavailable|paused|rate_limited, ...}; raises 42501 for a non-kiosk caller
-- and 22023 'invalid_input: <what>' for malformed input. Line indexes (lines[i], price_changed.lines[].index)
-- are 0-based positions in p_lines.
create function public.place_order(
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

    v_unit := v_size.price + v_mods_price;
    v_total := v_total + v_unit * v_qty;
    v_prices := v_prices || jsonb_build_object('index', v_i, 'unit_price', v_unit);
    v_items := v_items || jsonb_build_object('product_id', v_product.id, 'size_id', v_size.id, 'qty', v_qty,
                                             'unit_price', v_unit, 'title', v_product.ticket_name,
                                             'size_ml', v_size.ml, 'mods', v_mods);
  end loop;

  -- Availability, then price: nothing is stored unless both hold ---------------------------------
  if cardinality(v_off_products) > 0 or cardinality(v_off_mods) > 0 then
    return jsonb_build_object('status', 'unavailable',
      'product_ids', to_jsonb(array(select distinct unnest(v_off_products))),
      'modifier_ids', to_jsonb(array(select distinct unnest(v_off_mods))));
  end if;

  if v_total is distinct from p_expected_total then
    return jsonb_build_object('status', 'price_changed', 'total', v_total, 'lines', v_prices);
  end if;

  -- Number and insert ------------------------------------------------------------------------------
  v_day := public.biz_day(now(), (select value::int from public.settings where key = 'day_cutoff_hour'));

  -- The counter row stays locked until commit: concurrent orders get consecutive numbers, and a failed
  -- insert rolls the increment back, so there are no gaps.
  insert into public.day_counters as c (biz_day, last) values (v_day, 1)
    on conflict (biz_day) do update set last = c.last + 1
    returning c.last into v_number;

  insert into public.orders (id, biz_day, number, here, name, comment, total, kiosk_user)
  values (p_id, v_day, v_number, p_here, p_name, p_comment, v_total, auth.uid());

  insert into public.order_items (order_id, product_id, size_id, qty, unit_price, title, size_ml, mods)
  select p_id, e ->> 'product_id', (e ->> 'size_id')::bigint, (e ->> 'qty')::int, (e ->> 'unit_price')::int,
         e ->> 'title', (e ->> 'size_ml')::int, e -> 'mods'
    from jsonb_array_elements(v_items) with ordinality as t(e, n)
   order by n;

  return jsonb_build_object('status', 'ok', 'id', p_id, 'number', v_number, 'total', v_total,
                            'biz_day', v_day);
end;
$$;

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function public.place_order(uuid, jsonb, text, boolean, text, int) from public, anon;
grant execute on function public.place_order(uuid, jsonb, text, boolean, text, int) to authenticated;
