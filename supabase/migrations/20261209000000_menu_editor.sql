-- Menu editor: the admin adds and edits drinks and add-ons, archives instead of deleting, orders drinks within a
-- category and sets a group's «сколько можно выбрать»; menu photos go to the Storage bucket menu-photos.
-- place_order stores every order the kiosk sends after «Бариста: принято»: pause, stop-list and archive are checked
-- on the kiosk before that screen, so here they only leave an 'unavailable' note (kept = true).
--
-- Backward compatibility: an old cached kiosk reads no new column and calls place_order with 6 named arguments,
-- which resolve to the new function through p_kiosk_no's default. It never gets 'paused' or 'unavailable' again,
-- only 'ok'. A new kiosk on the old database: Task 4 reads the new columns and falls back when they are missing.

-- Columns -------------------------------------------------------------------------------------------

alter table public.products add column archived boolean not null default false;
alter table public.product_sizes add column archived boolean not null default false;
alter table public.modifiers add column archived boolean not null default false;

-- photo: null = the bundled public/photos/<id>.webp (found by id), else a Storage URL. No client read it before.
alter table public.products alter column photo drop not null;
update public.products set photo = null;

-- The number the kiosk shows the guest: its own daily counter, so it exists before the server has the order.
alter table public.orders add column kiosk_no int;

-- Journals ------------------------------------------------------------------------------------------

alter table public.admin_events drop constraint admin_events_kind_check,
  add constraint admin_events_kind_check check (kind in ('price', 'available', 'pause', 'discount', 'product',
                                                         'modifier', 'group', 'hours', 'pin', 'telegram'));

-- client_error: an unhandled error in the kiosk app (no guest data).
alter table public.kiosk_events drop constraint kiosk_events_kind_check,
  add constraint kiosk_events_kind_check check (kind in ('send_failed', 'offline_screen', 'price_changed',
                                                         'unavailable', 'not_accepted', 'client_error'));

-- Same signature and body as in 20261208000000_discounts.sql, plus 'client_error'. CREATE OR REPLACE keeps the grants.
create or replace function public.log_kiosk_event(p_kind text, p_order uuid, p_detail jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('send_failed', 'offline_screen', 'price_changed', 'unavailable', 'not_accepted',
                                      'client_error') then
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

-- Helpers -------------------------------------------------------------------------------------------

-- {ru, kk, en} trimmed, or null when it is not valid: ru 1..p_max chars, kk/en strings up to p_max (empty, json null
-- or missing = the kiosk shows ru).
create function public.menu_text(p jsonb, p_max int) returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_out jsonb := '{}';
  v_key text;
  v_val text;
begin
  if jsonb_typeof(p) is distinct from 'object' then
    return null;
  end if;
  foreach v_key in array array['ru', 'kk', 'en'] loop
    if p ? v_key and jsonb_typeof(p -> v_key) not in ('string', 'null') then
      return null;
    end if;
    v_val := btrim(coalesce(p ->> v_key, ''));
    if char_length(v_val) > p_max or (v_key = 'ru' and v_val = '') then
      return null;
    end if;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end;
$$;

-- A drink as the journal keeps it: the save_product input shape with its live sizes, so «Вернуть» can save it back.
create function public.product_json(p_id text) returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'category_id', p.category_id, 'name', p.name, 'description', p.description, 'badge', p.badge,
    'ticket_name', p.ticket_name, 'photo', p.photo, 'archived', p.archived, 'available', p.available, 'sort', p.sort,
    'sizes', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'ml', s.ml, 'price', s.price) order by s.sort, s.id)
                         from public.product_sizes s where s.product_id = p.id and not s.archived), '[]'),
    'groups', coalesce((select jsonb_agg(g.group_id order by g.group_id)
                          from public.product_modifier_groups g where g.product_id = p.id), '[]'))
  from public.products p where p.id = p_id
$$;

-- A whole-tenge price 1..100000 from json, or null (guarded: a bad value is 22023 later, never 22P02).
create function public.menu_price(p jsonb) returns int
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) = 'number' and p::text ~ '^\d{1,6}$' and p::text::int between 1 and 100000
              then p::text::int end
$$;

-- save_product ---------------------------------------------------------------------------------------

-- p = {id?, category_id, name:{ru,kk,en}, description:{ru,kk,en}, badge: null|'hit'|'season', ticket_name?, photo?,
--      sizes:[{id?, ml, price}] (1..3, in display order), groups: text[]}. Returns the drink's id.
-- Sizes keep their ids; a live size left out of `sizes` is archived, an archived one listed by id comes back.
-- `photo` left out keeps the current one. An empty or missing ticket_name = category prefix + name.ru (ticketName
-- in src/data.ts).
create function public.save_product(p jsonb) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id       text;
  v_new      boolean;
  v_old      public.products;
  v_cat      text;
  v_name     jsonb;
  v_desc     jsonb;
  v_badge    text;
  v_ticket   text;
  v_photo    text;
  v_size     jsonb;
  v_i        int;
  v_size_id  bigint;
  v_ml       int;
  v_price    int;
  v_kept     bigint[] := '{}';
  v_groups   text[];
  v_before   jsonb;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'invalid_input: product' using errcode = '22023';
  end if;

  v_new := p -> 'id' is null or jsonb_typeof(p -> 'id') = 'null';
  if not v_new then
    v_id := case when jsonb_typeof(p -> 'id') = 'string' then p ->> 'id' end;
    select * into v_old from public.products where id = v_id for update;
    if not found then
      raise exception 'invalid_input: id' using errcode = '22023';
    end if;
  end if;

  v_cat := case when jsonb_typeof(p -> 'category_id') = 'string' then p ->> 'category_id' end;
  if not exists (select 1 from public.categories where id = v_cat) then
    raise exception 'invalid_input: category' using errcode = '22023';
  end if;

  v_name := public.menu_text(p -> 'name', 40);
  if v_name is null then
    raise exception 'invalid_input: name' using errcode = '22023';
  end if;
  v_desc := public.menu_text(p -> 'description', 200);
  if v_desc is null then
    raise exception 'invalid_input: description' using errcode = '22023';
  end if;

  if jsonb_typeof(p -> 'badge') is not distinct from 'null' or p -> 'badge' is null then
    v_badge := null;
  elsif p ->> 'badge' in ('hit', 'season') and jsonb_typeof(p -> 'badge') = 'string' then
    v_badge := p ->> 'badge';
  else
    raise exception 'invalid_input: badge' using errcode = '22023';
  end if;

  if p ? 'ticket_name' and jsonb_typeof(p -> 'ticket_name') not in ('string', 'null') then
    raise exception 'invalid_input: ticket_name' using errcode = '22023';
  end if;
  v_ticket := nullif(btrim(coalesce(p ->> 'ticket_name', '')), '');
  if char_length(v_ticket) > 60 then
    raise exception 'invalid_input: ticket_name' using errcode = '22023';
  end if;
  -- TICKET_PREFIX in src/data.ts
  v_ticket := coalesce(v_ticket, case v_cat when 'tea' then 'Чай ' when 'lemonade' then 'Лимонад '
                                            when 'smoothie' then 'Смузи ' when 'shake' then 'Милкшейк ' else '' end
                                 || (v_name ->> 'ru'));

  if p ? 'photo' then
    -- a bundled photo's name (public/photos/<name>.webp) or a public URL in the menu-photos bucket
    if jsonb_typeof(p -> 'photo') not in ('string', 'null')
       or char_length(p ->> 'photo') > 500
       or not (p ->> 'photo' ~ '^[a-z0-9][a-z0-9-]*$'
               or p ->> 'photo' ~ '^https?://[^\s/]+/storage/v1/object/public/menu-photos/[^\s/?#]+$') then
      raise exception 'invalid_input: photo' using errcode = '22023';
    end if;
    v_photo := p ->> 'photo';
  else
    v_photo := v_old.photo;   -- null for a new drink
  end if;

  if coalesce(jsonb_array_length(case when jsonb_typeof(p -> 'sizes') = 'array' then p -> 'sizes' end), 0)
     not between 1 and 3 then
    raise exception 'invalid_input: sizes' using errcode = '22023';
  end if;
  for v_size in select e from jsonb_array_elements(p -> 'sizes') as t(e) loop
    if jsonb_typeof(v_size) <> 'object'
       or (v_size -> 'ml' is not null and jsonb_typeof(v_size -> 'ml') <> 'null'
           and not (jsonb_typeof(v_size -> 'ml') = 'number' and v_size ->> 'ml' ~ '^\d{1,4}$'
                    and (v_size ->> 'ml')::int between 1 and 2000)) then
      raise exception 'invalid_input: sizes' using errcode = '22023';
    end if;
    if public.menu_price(v_size -> 'price') is null then
      raise exception 'invalid_input: price' using errcode = '22023';
    end if;
    if v_size -> 'id' is not null and jsonb_typeof(v_size -> 'id') <> 'null' then
      v_size_id := case when jsonb_typeof(v_size -> 'id') = 'number' and v_size ->> 'id' ~ '^\d{1,18}$'
                        then (v_size ->> 'id')::bigint end;
      -- only this drink's own sizes, each once
      if v_new or v_size_id is null or v_size_id = any(v_kept)
         or not exists (select 1 from public.product_sizes where id = v_size_id and product_id = v_id) then
        raise exception 'invalid_input: sizes' using errcode = '22023';
      end if;
      v_kept := v_kept || v_size_id;
    end if;
  end loop;

  if jsonb_typeof(p -> 'groups') is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(p -> 'groups') as e where jsonb_typeof(e) <> 'string') then
    raise exception 'invalid_input: groups' using errcode = '22023';
  end if;
  v_groups := array(select distinct jsonb_array_elements_text(p -> 'groups'));
  if (select count(*) from public.modifier_groups where id = any(v_groups)) <> cardinality(v_groups) then
    raise exception 'invalid_input: groups' using errcode = '22023';
  end if;

  -- Write ---------------------------------------------------------------------------------------------
  if v_new then
    loop
      v_id := 'p-' || substr(md5(gen_random_uuid()::text), 1, 8);
      exit when not exists (select 1 from public.products where id = v_id);
    end loop;
    insert into public.products (id, category_id, name, description, photo, badge, art, sort, ticket_name)
    values (v_id, v_cat, v_name, v_desc, v_photo, v_badge,
            coalesce((select art from public.products where category_id = v_cat order by sort, id limit 1), '{"v":"cup"}'),
            coalesce((select max(sort) + 1 from public.products where category_id = v_cat), 0),
            v_ticket);
  else
    v_before := public.product_json(v_id);
    update public.products set
      category_id = v_cat,
      name        = v_name,
      description = v_desc,
      photo       = v_photo,
      badge       = v_badge,
      ticket_name = v_ticket,
      -- a drink moved to another category goes to its end
      sort        = case when v_cat = v_old.category_id then sort
                         else coalesce((select max(sort) + 1 from public.products where category_id = v_cat), 0) end
    where id = v_id;
  end if;

  -- Sizes are never deleted: a live size left out is archived. Every size is parked on a negative sort first, so
  -- the unique (product_id, sort) index does not trip over a reorder; then the listed sizes take 0..2 in order and
  -- archived ones 100+, after them for an old cached kiosk that still shows archived sizes.
  update public.product_sizes s set sort = -r.n, archived = s.archived or s.id <> all(v_kept)
    from (select id, row_number() over (order by sort, id) as n
            from public.product_sizes where product_id = v_id) as r
   where s.id = r.id;
  for v_size, v_i in select e, n - 1 from jsonb_array_elements(p -> 'sizes') with ordinality as t(e, n) loop
    v_ml := case when jsonb_typeof(v_size -> 'ml') = 'number' then (v_size ->> 'ml')::int end;
    v_price := public.menu_price(v_size -> 'price');
    if v_size -> 'id' is not null and jsonb_typeof(v_size -> 'id') <> 'null' then
      update public.product_sizes set ml = v_ml, price = v_price, sort = v_i, archived = false
       where id = (v_size ->> 'id')::bigint;
    else
      insert into public.product_sizes (product_id, ml, price, sort) values (v_id, v_ml, v_price, v_i);
    end if;
  end loop;
  update public.product_sizes s set sort = 99 - s.sort
   where s.product_id = v_id and s.sort < 0;

  delete from public.product_modifier_groups where product_id = v_id and group_id <> all(v_groups);
  insert into public.product_modifier_groups (product_id, group_id)
  select v_id, g from unnest(v_groups) as g
  on conflict do nothing;

  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'product', 'product:' || v_id, v_before, public.product_json(v_id));
  return v_id;
end;
$$;

-- set_archived, move_product -------------------------------------------------------------------------

-- p_kind: product | modifier. Archived rows stay for old orders, reports and the outbox; the kiosk hides them.
create function public.set_archived(p_kind text, p_id text, p_archived boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before boolean;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_archived is null then
    raise exception 'invalid_input: archived' using errcode = '22023';
  end if;

  if p_kind = 'product' then
    select archived into v_before from public.products where id = p_id for update;
    update public.products set archived = p_archived where id = p_id;
  elsif p_kind = 'modifier' then
    select archived into v_before from public.modifiers where id = p_id for update;
    update public.modifiers set archived = p_archived where id = p_id;
  else
    raise exception 'invalid_input: kind' using errcode = '22023';
  end if;
  if not found then
    raise exception 'invalid_input: id' using errcode = '22023';
  end if;

  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), p_kind, p_kind || ':' || p_id, to_jsonb(v_before), to_jsonb(p_archived));
end;
$$;

-- p_dir -1 = up, 1 = down: swaps sort with the nearest live drink of the same category. None there = no-op.
create function public.move_product(p_id text, p_dir int) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_self  public.products;
  v_other public.products;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_dir is null or p_dir not in (-1, 1) then
    raise exception 'invalid_input: dir' using errcode = '22023';
  end if;

  -- Two quick taps move twice, one after the other, never both from the same starting order.
  perform 1 from public.products where category_id = (select category_id from public.products where id = p_id)
    order by id for update;
  select * into v_self from public.products where id = p_id;
  if not found then
    raise exception 'invalid_input: id' using errcode = '22023';
  end if;

  select * into v_other from public.products
   where category_id = v_self.category_id and not archived and id <> v_self.id
     and case when p_dir < 0 then sort < v_self.sort else sort > v_self.sort end
   order by case when p_dir < 0 then -sort else sort end
   limit 1;
  if not found then
    return;
  end if;

  update public.products set sort = v_other.sort where id = v_self.id;
  update public.products set sort = v_self.sort where id = v_other.id;
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'product', 'product:' || v_self.id, jsonb_build_object('sort', v_self.sort),
          jsonb_build_object('sort', v_other.sort, 'swapped', v_other.id));
end;
$$;

-- save_modifier, set_group_max ------------------------------------------------------------------------

-- m = {id?, group_id, name:{ru,kk,en}, price}. Returns the add-on's id; a new one goes to the end of its group.
create function public.save_modifier(m jsonb) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     text;
  v_group  text;
  v_name   jsonb;
  v_price  int;
  v_before jsonb;
  v_after  jsonb;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(m) is distinct from 'object' then
    raise exception 'invalid_input: modifier' using errcode = '22023';
  end if;

  if m -> 'id' is not null and jsonb_typeof(m -> 'id') <> 'null' then
    v_id := case when jsonb_typeof(m -> 'id') = 'string' then m ->> 'id' end;
    select to_jsonb(x) - 'available' - 'archived' - 'sort' into v_before
      from public.modifiers x where id = v_id for update;
    if not found then
      raise exception 'invalid_input: id' using errcode = '22023';
    end if;
  end if;

  v_group := case when jsonb_typeof(m -> 'group_id') = 'string' then m ->> 'group_id' end;
  if not exists (select 1 from public.modifier_groups where id = v_group) then
    raise exception 'invalid_input: group' using errcode = '22023';
  end if;
  v_name := public.menu_text(m -> 'name', 30);
  if v_name is null then
    raise exception 'invalid_input: name' using errcode = '22023';
  end if;
  v_price := public.menu_price(m -> 'price');
  if v_price is null then
    raise exception 'invalid_input: price' using errcode = '22023';
  end if;

  if v_before is null then
    loop
      v_id := 'm-' || substr(md5(gen_random_uuid()::text), 1, 8);
      exit when not exists (select 1 from public.modifiers where id = v_id);
    end loop;
    insert into public.modifiers (id, group_id, name, price, sort)
    values (v_id, v_group, v_name, v_price, coalesce((select max(sort) + 1 from public.modifiers), 0));
  else
    update public.modifiers set group_id = v_group, name = v_name, price = v_price where id = v_id;
  end if;

  v_after := jsonb_build_object('id', v_id, 'group_id', v_group, 'name', v_name, 'price', v_price);
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'modifier', 'modifier:' || v_id, v_before, v_after);
  return v_id;
end;
$$;

-- «Сколько можно выбрать» of a fixed group, 1..5.
create function public.set_group_max(p_group text, p_max int) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before int;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_max is null or p_max not between 1 and 5 then
    raise exception 'invalid_input: max' using errcode = '22023';
  end if;
  select max_select into v_before from public.modifier_groups where id = p_group for update;
  if not found then
    raise exception 'invalid_input: group' using errcode = '22023';
  end if;

  update public.modifier_groups set max_select = p_max where id = p_group;
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'group', 'group:' || p_group, to_jsonb(v_before), to_jsonb(p_max));
end;
$$;

-- Storage --------------------------------------------------------------------------------------------

-- Public read (the kiosk loads photos by URL); the admin client uploads ~800 px WebP, the limit stops a huge file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-photos', 'menu-photos', true, 2097152, '{image/webp,image/jpeg}')
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

create policy "admin uploads menu photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-photos' and (select public.app_role()) = 'admin');
-- An UPDATE (and an upsert) also has to pass a SELECT policy; public URLs do not go through RLS, so this one only
-- lets the admin replace a file.
create policy "admin reads menu photos" on storage.objects for select to authenticated
  using (bucket_id = 'menu-photos' and (select public.app_role()) = 'admin');
create policy "admin replaces menu photos" on storage.objects for update to authenticated
  using (bucket_id = 'menu-photos' and (select public.app_role()) = 'admin')
  with check (bucket_id = 'menu-photos' and (select public.app_role()) = 'admin');

-- place_order ---------------------------------------------------------------------------------------

-- The body of 20261208000000_discounts.sql (both advisory locks, the rate limit, guarded casts, priced_at
-- discounts, price_mismatch, and price_changed for an old kiosk) with:
--   * no 'paused' answer, and no 'unavailable' answer: a stop-listed or archived drink, size or add-on is stored
--     and noted in one kiosk_events 'unavailable' row with kept = true. A size counts as its drink; an add-on no
--     longer in the drink's groups, or over its group's max_select, is noted as an add-on;
--   * p_kiosk_no, the kiosk's own order number, stored when 1..9999 (else null: never a reason to refuse).
-- Dropped first: a 7th parameter beside the old 6-argument function would be an overload that PostgREST cannot
-- choose between (PGRST203). Old kiosks' 6 named arguments resolve to this one through the default.
drop function public.place_order(uuid, jsonb, text, boolean, text, int);

create function public.place_order(
  p_id uuid,
  p_lines jsonb,
  p_name text,
  p_here boolean,
  p_comment text,
  p_expected_total int,
  p_kiosk_no int default null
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
  v_day := public.biz_day(now(), (select value::int from public.settings where key = 'day_cutoff_hour'));

  -- The counter row stays locked until commit: concurrent orders get consecutive numbers, and a failed
  -- insert rolls the increment back, so there are no gaps.
  insert into public.day_counters as c (biz_day, last) values (v_day, 1)
    on conflict (biz_day) do update set last = c.last + 1
    returning c.last into v_number;

  insert into public.orders (id, biz_day, number, here, name, comment, total, kiosk_user, price_mismatch, kiosk_no)
  values (p_id, v_day, v_number, p_here, p_name, p_comment, v_stored, auth.uid(), v_mismatch,
          case when p_kiosk_no between 1 and 9999 then p_kiosk_no end);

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

-- Privileges -------------------------------------------------------------------------------------

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function
  public.place_order(uuid, jsonb, text, boolean, text, int, int),
  public.save_product(jsonb),
  public.set_archived(text, text, boolean),
  public.move_product(text, int),
  public.save_modifier(jsonb),
  public.set_group_max(text, int)
  from public, anon;
grant execute on function
  public.place_order(uuid, jsonb, text, boolean, text, int, int),
  public.save_product(jsonb),
  public.set_archived(text, text, boolean),
  public.move_product(text, int),
  public.save_modifier(jsonb),
  public.set_group_max(text, int)
  to authenticated;

-- Internal helpers: called only from the functions above, which run as their owner.
revoke execute on function
  public.menu_text(jsonb, int),
  public.product_json(text),
  public.menu_price(jsonb)
  from public, anon, authenticated;
