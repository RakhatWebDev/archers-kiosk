-- «Скидка на все напитки»: one rule for the whole menu beside the drinks' own (20261208000000_discounts.sql), the owner's
-- «after 20:00 everything is −20 %». One settings row, shop_discount: null (none) or the shape of set_discount,
--   {"on", "pct", "mode", "days", "from", "to"}
-- A drink added later is under it too, which a rule copied to every drink would miss. The larger of the two discounts of
-- a drink holds, they are never added up. An add-on is at its full price, as before.
--
-- place_order asks discount_pct for the moment each line was priced, so it needs no change, and neither do the report and
-- the day's summary: they read what place_order wrote on the order's lines.
--
-- The row starts as null: applying this file changes no price. Backward compatibility: a kiosk or an admin of an older
-- build does not ask for this key. Such a kiosk shows full prices; with the discount on, its orders are stored for the sum
-- it showed and marked price_mismatch, so the build comes first and the owner turns the discount on after it.

insert into public.settings (key, value) values ('shop_discount', 'null');

-- The rule's shape, taken out of set_discount so both savers check the same: the clean rule (days sorted), or 22023.
-- Strict JSON types, guarded casts (a bad value is 22023, never 22P02).
create function public.discount_rule(p_rule jsonb) returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_pct  smallint;
  v_mode text;
  v_days smallint[];
  v_from smallint;
  v_to   smallint;
begin
  if jsonb_typeof(p_rule) is distinct from 'object' then
    raise exception 'invalid_input: rule' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rule -> 'on') is distinct from 'boolean' then
    raise exception 'invalid_input: on' using errcode = '22023';
  end if;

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

  return jsonb_build_object('on', (p_rule ->> 'on')::boolean, 'pct', v_pct, 'mode', v_mode, 'days', to_jsonb(v_days),
                            'from', v_from, 'to', v_to);
end;
$$;

-- Same signature, checks and journal rows as in 20261208000000_discounts.sql. CREATE OR REPLACE keeps the grants.
create or replace function public.set_discount(p_product_ids text[], p_rule jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     text;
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

  if jsonb_typeof(coalesce(p_rule, 'null')) <> 'null' then
    v_after := public.discount_rule(p_rule);
  end if;

  foreach v_id in array p_product_ids loop
    v_before := (select jsonb_build_object('on', d.enabled, 'pct', d.pct, 'mode', d.mode, 'days', to_jsonb(d.days),
                                           'from', d.from_min, 'to', d.to_min)
                   from public.product_discounts d where d.product_id = v_id);
    if v_after is null then
      delete from public.product_discounts where product_id = v_id;
    else
      insert into public.product_discounts as d (product_id, enabled, pct, mode, days, from_min, to_min, updated_at)
      values (v_id, (v_after ->> 'on')::boolean, (v_after ->> 'pct')::smallint, v_after ->> 'mode',
              array(select e::smallint from jsonb_array_elements_text(v_after -> 'days') as e),
              (v_after ->> 'from')::smallint, (v_after ->> 'to')::smallint, now())
      on conflict (product_id) do update
        set enabled = excluded.enabled, pct = excluded.pct, mode = excluded.mode, days = excluded.days,
            from_min = excluded.from_min, to_min = excluded.to_min, updated_at = excluded.updated_at;
    end if;
    insert into public.admin_events (actor, kind, ref, before, after)
    values (auth.uid(), 'discount', 'product:' || v_id, v_before, v_after);
  end loop;
end;
$$;

-- p_rule as in set_discount; null removes the discount. One admin_events row, none when nothing changes.
create function public.set_shop_discount(p_rule jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after  jsonb := 'null';
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_rule, 'null')) <> 'null' then
    v_after := public.discount_rule(p_rule);
  end if;

  select value into v_before from public.settings where key = 'shop_discount' for update;
  if v_before is not distinct from v_after then
    return;
  end if;
  update public.settings set value = v_after where key = 'shop_discount';
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'discount', 'shop', nullif(v_before, 'null'), nullif(v_after, 'null'));
end;
$$;

-- What a rule gives at a moment, 0 when nothing (isActive in src/discount.ts). For a window over midnight the day is the
-- day it starts: «Пт 22:00–02:00» is still on at 01:59 on Saturday.
create function public.rule_pct(p_on boolean, p_pct int, p_mode text, p_days smallint[], p_from int, p_to int, p_at timestamptz)
returns int
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_l   timestamp := (p_at at time zone 'UTC') + interval '5 hours';
  v_dow smallint := (extract(isodow from v_l)::int - 1)::smallint;
  v_min int := extract(hour from v_l)::int * 60 + extract(minute from v_l)::int;
begin
  if p_on is not true or p_at is null then
    return 0;
  end if;
  if p_mode = 'always' then
    return p_pct;
  end if;
  if p_from < p_to then
    if v_dow = any(p_days) and v_min >= p_from and v_min < p_to then
      return p_pct;
    end if;
  elsif (v_dow = any(p_days) and v_min >= p_from)
     or (((v_dow + 6) % 7)::smallint = any(p_days) and v_min < p_to) then
    return p_pct;
  end if;
  return 0;
end;
$$;

-- The drink's discount % at a moment: its own or the shop's, whichever is larger; 0 when it has none then.
-- CREATE OR REPLACE keeps the grants.
create or replace function public.discount_pct(p_product text, p_at timestamptz) returns int
language sql
stable
set search_path = ''
as $$
  select greatest(
    coalesce((select public.rule_pct(d.enabled, d.pct, d.mode, d.days, d.from_min, d.to_min, p_at)
                from public.product_discounts d where d.product_id = p_product), 0),
    coalesce((select public.rule_pct((s.value ->> 'on')::boolean, (s.value ->> 'pct')::int, s.value ->> 'mode',
                                     array(select e::smallint from jsonb_array_elements_text(s.value -> 'days') as e),
                                     (s.value ->> 'from')::int, (s.value ->> 'to')::int, p_at)
                from public.settings s where s.key = 'shop_discount' and jsonb_typeof(s.value) = 'object'), 0))
$$;

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough. discount_pct runs
-- as whoever calls it (db-check: a signed-in user), so rule_pct is theirs as well.
revoke execute on function public.discount_rule(jsonb) from public, anon, authenticated;
revoke execute on function
  public.set_shop_discount(jsonb),
  public.rule_pct(boolean, int, text, smallint[], int, int, timestamptz)
  from public, anon;
grant execute on function
  public.set_shop_discount(jsonb),
  public.rule_pct(boolean, int, text, smallint[], int, int, timestamptz)
  to authenticated;
