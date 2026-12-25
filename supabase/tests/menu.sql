-- The menu and its editor (20261201120338_menu_seed.sql, 20261209000000_menu_editor.sql) on a throwaway database,
-- one transaction rolled back:
--
--   1. the seed as the kiosk reads it
--   2. save_product validates; a new drink: id, ticket name, art, place at the end of its category
--   3. re-save: sizes kept by id, left-out ones archived and parked last, another drink's size refused
--   4. move_product swaps with the nearest live drink, a no-op at the end
--   5. save_modifier, set_group_max; one admin_events row per write
--   6. only the admin edits the menu; menu-photos: the bucket's limits, only the admin uploads

begin;
\ir _helpers.psql

create temp table r (k text primary key, v jsonb);
grant all on r to public;

create function pg_temp.journal(p_since bigint, p_kind text) returns jsonb
language sql
stable
security definer
as $$ select coalesce(jsonb_agg(jsonb_build_object('actor', actor, 'ref', ref, 'before', before, 'after', after) order by id), '[]')
        from public.admin_events where id > p_since and kind = p_kind $$;

create function pg_temp.sizes(p_product text) returns jsonb
language sql
stable
as $$ select jsonb_agg(jsonb_build_array(id, ml, price, archived) order by sort) from public.product_sizes where product_id = p_product $$;

insert into r values ('since', to_jsonb(coalesce((select max(id) from public.admin_events), 0)));

-- 1. The seed ---------------------------------------------------------------------------------------

select pg_temp.act('kiosk');
do $$
begin
  perform pg_temp.eq((select count(*) >= 35 from public.products), true, 'products');
  perform pg_temp.eq((select count(*) from public.categories), 7::bigint, 'categories');
  perform pg_temp.eq((select count(*) >= 11 from public.modifiers), true, 'modifiers');
  perform pg_temp.eq((select count(*) from public.products where not available or archived), 0::bigint, 'products off');
  perform pg_temp.eq((select count(*) from public.modifiers where not available or archived), 0::bigint, 'modifiers off');
  perform pg_temp.eq((select jsonb_agg(jsonb_build_array(ml, price) order by sort) from public.product_sizes where product_id = 'latte'),
                     '[[350, 1290], [450, 1390]]'::jsonb, 'latte sizes');
  perform pg_temp.eq((select array_agg(group_id order by group_id) from public.product_modifier_groups where product_id = 'latte'),
                     array['milk', 'syrup'], 'latte groups');
  perform pg_temp.eq((select ticket_name from public.products where id = 'tea-kazakh'), 'Чай Казахский', 'tea-kazakh ticket_name');
  perform pg_temp.eq((select name ->> 'ru' from public.modifier_groups where id = 'extra'), 'Дополнительно', 'extra group name');
end;
$$;

-- 2. A new drink --------------------------------------------------------------------------------------

select pg_temp.act('admin');
do $$
declare
  d   jsonb := pg_temp.test_drink();
  bad record;
  v_id text;
begin
  for bad in select * from (values
      (d || '{"name": {"ru": "", "kk": "", "en": ""}}', 'name'), (d || '{"name": {"ru": " ", "kk": "", "en": ""}}', 'name'),
      (d || '{"sizes": []}', 'sizes'),
      (d || '{"sizes": [{"ml": 350, "price": 900}, {"ml": 350, "price": 900}, {"ml": 350, "price": 900}, {"ml": 350, "price": 900}]}', 'sizes'),
      (d || '{"sizes": [{"ml": 350, "price": 0}]}', 'price'), (d || '{"sizes": [{"ml": 350, "price": 100001}]}', 'price'),
      (d || '{"photo": "javascript:alert(1)"}', 'photo'), (d || '{"photo": "https://example.com/a.webp"}', 'photo'),
      (d || '{"category_id": "no-such"}', 'category'), (d || '{"groups": ["no-such"]}', 'groups'), (d || '{"badge": "new"}', 'badge')
    ) as t(p, what) loop
    perform pg_temp.refused(format('select public.save_product(%L)', bad.p), '22023', 'invalid_input: ' || bad.what,
                            'save_product ' || bad.what);
  end loop;

  v_id := public.save_product(d);
  perform public.set_archived('product', v_id, true);
  perform pg_temp.eq(v_id ~ '^p-[0-9a-f]{8}$', true, 'new id ' || v_id);
  insert into r values ('drink', to_jsonb(v_id));

  perform pg_temp.eq((select (category_id, ticket_name, photo, badge, archived, available) from public.products where id = v_id),
                     ('tea'::text, 'Чай db-check'::text, null::text, 'hit'::text, true, true), 'new drink');
  -- the art of the category's first drink, the place after its last
  perform pg_temp.eq((select art from public.products where id = v_id),
                     (select art from public.products where category_id = 'tea' and id <> v_id order by sort, id limit 1), 'art');
  perform pg_temp.eq((select sort from public.products where id = v_id),
                     (select max(sort) + 1 from public.products where category_id = 'tea' and id <> v_id), 'sort');
  perform pg_temp.eq((select jsonb_agg(jsonb_build_array(ml, price, archived) order by sort) from public.product_sizes where product_id = v_id),
                     '[[350, 900, false], [450, 1100, false]]'::jsonb, 'new sizes');
  perform pg_temp.eq((select array_agg(group_id) from public.product_modifier_groups where product_id = v_id), array['syrup'], 'new groups');
end;
$$;

-- 3. Re-save --------------------------------------------------------------------------------------

do $$
declare
  v_id text := (select v #>> '{}' from r where k = 'drink');
  s    jsonb := pg_temp.sizes(v_id);
  v_after jsonb;
begin
  -- the first size keeps its id with a new price, the second is left out → archived, a third is added;
  -- a json null kk/en is an empty one, as a missing key is
  perform pg_temp.eq(public.save_product(pg_temp.test_drink() || jsonb_build_object('id', v_id, 'badge', null,
    'ticket_name', 'Чай проверка', 'name', '{"ru": "db-check", "kk": null, "en": null}'::jsonb,
    'sizes', jsonb_build_array(jsonb_build_object('id', s -> 0 -> 0, 'ml', 350, 'price', 950), '{"ml": 500, "price": 1200}'::jsonb))),
    v_id, 'saved id');
  v_after := pg_temp.sizes(v_id);
  -- archived sizes are parked after the live ones (sort ≥ 100)
  perform pg_temp.eq((select jsonb_agg(e - 0) from jsonb_array_elements(v_after) e),
                     '[[350, 950, false], [500, 1200, false], [450, 1100, true]]'::jsonb, 'sizes');
  perform pg_temp.eq((v_after -> 0 -> 0, v_after -> 2 -> 0), (s -> 0 -> 0, s -> 1 -> 0), 'size ids kept');
  perform pg_temp.eq((select max(sort) >= 100 from public.product_sizes where product_id = v_id and archived), true, 'parked');
  perform pg_temp.eq((select (ticket_name, badge, name) from public.products where id = v_id),
                     ('Чай проверка'::text, null::text, '{"ru": "db-check", "kk": "", "en": ""}'::jsonb), 'resaved drink');
  -- a size of another drink cannot be taken over
  perform pg_temp.refused(format('select public.save_product(%L)', pg_temp.test_drink() || jsonb_build_object('id', v_id,
    'sizes', jsonb_build_array(jsonb_build_object('id', pg_temp.size_id('latte', 350), 'ml', 350, 'price', 900)))),
    '22023', 'invalid_input: sizes', 'another drink''s size');
end;
$$;

-- 4. Move -----------------------------------------------------------------------------------------

do $$
declare
  v_id   text := (select v #>> '{}' from r where k = 'drink');
  s0     int := (select sort from public.products where id = v_id);
  v_prev int := (select max(sort) from public.products where category_id = 'tea' and not archived and sort < s0);
begin
  -- the test drink is last: +1 is a no-op without a journal row; -1 and +1 swap back
  perform public.move_product(p_id := v_id, p_dir := 1);
  perform pg_temp.eq((select sort from public.products where id = v_id), s0, 'move past the end');
  perform public.move_product(p_id := v_id, p_dir := -1);
  perform pg_temp.eq((select sort from public.products where id = v_id), v_prev, 'moved up');
  perform pg_temp.eq((select count(*) from public.products where category_id = 'tea' and sort = s0), 1::bigint, 'swapped');
  perform public.move_product(p_id := v_id, p_dir := 1);
  perform pg_temp.eq((select sort from public.products where id = v_id), s0, 'moved back');
  perform pg_temp.refused(format('select public.move_product(p_id := %L, p_dir := 2)', v_id), '22023', 'invalid_input: dir', 'dir 2');
end;
$$;

-- 5. Add-ons, group max, journal -------------------------------------------------------------------

do $$
declare
  v_id  text := (select v #>> '{}' from r where k = 'drink');
  v_mod text;
  v_since bigint := (select (v #>> '{}')::bigint from r where k = 'since');
  v_products jsonb;
begin
  perform pg_temp.refused('select public.save_modifier(''{"group_id": "syrup", "name": {"ru": ""}, "price": 150}'')',
                          '22023', 'invalid_input: name', 'modifier name');
  perform pg_temp.refused('select public.save_modifier(''{"group_id": "syrup", "name": {"ru": "db-check"}, "price": 0}'')',
                          '22023', 'invalid_input: price', 'modifier price');
  perform pg_temp.refused('select public.save_modifier(''{"group_id": "no-such", "name": {"ru": "db-check"}, "price": 150}'')',
                          '22023', 'invalid_input: group', 'modifier group');
  v_mod := public.save_modifier('{"group_id": "syrup", "name": {"ru": "db-check", "kk": "", "en": ""}, "price": 150}');
  perform public.set_archived('modifier', v_mod, true);
  perform pg_temp.eq(v_mod ~ '^m-[0-9a-f]{8}$', true, 'new modifier id ' || v_mod);
  perform pg_temp.eq(public.save_modifier(jsonb_build_object('id', v_mod, 'group_id', 'syrup',
                       'name', '{"ru": "db-check 2", "kk": "", "en": ""}'::jsonb, 'price', 170)), v_mod, 'resaved modifier');
  perform pg_temp.eq((select (name, price, archived) from public.modifiers where id = v_mod),
                     ('{"ru": "db-check 2", "kk": "", "en": ""}'::jsonb, 170, true), 'modifier');

  perform pg_temp.refused('select public.set_group_max(p_group := ''extra'', p_max := 0)', '22023', 'invalid_input: max', 'max 0');
  perform pg_temp.refused('select public.set_group_max(p_group := ''extra'', p_max := 6)', '22023', 'invalid_input: max', 'max 6');
  perform pg_temp.refused('select public.set_group_max(p_group := ''no-such'', p_max := 2)', '22023', 'invalid_input: group', 'no group');
  perform public.set_group_max(p_group := 'extra', p_max := 3);
  perform pg_temp.act('kiosk');
  perform pg_temp.eq((select max_select from public.modifier_groups where id = 'extra'), 3, 'max_select read by the kiosk');
  perform pg_temp.act('admin');

  -- one journal row per write: create, archive, re-save, two moves (the no-op logs none)
  v_products := pg_temp.journal(v_since, 'product');
  perform pg_temp.eq((select array_agg(e ->> 'ref') from jsonb_array_elements(v_products) e), array_fill('product:' || v_id, array[5]),
                     'product journal');
  perform pg_temp.eq((select count(*) from jsonb_array_elements(v_products) e where e ->> 'actor' = pg_temp.uid('admin')::text),
                     5::bigint, 'journal actor');
  perform pg_temp.eq(v_products -> 0 -> 'before', 'null'::jsonb, 'create has no before');
  perform pg_temp.eq((v_products -> 1 -> 'before', v_products -> 1 -> 'after'), ('false'::jsonb, 'true'::jsonb), 'archive journal');
  perform pg_temp.eq(v_products -> 2 -> 'before' ->> 'badge', 'hit', 're-save before');
  perform pg_temp.eq((select array_agg(e ->> 'ref') from jsonb_array_elements(pg_temp.journal(v_since, 'modifier')) e),
                     array_fill('modifier:' || v_mod, array[3]), 'modifier journal');
  perform pg_temp.eq((select jsonb_agg(jsonb_build_array(e -> 'ref', e -> 'before', e -> 'after')) from jsonb_array_elements(pg_temp.journal(v_since, 'group')) e),
                     '[["group:extra", 2, 3]]'::jsonb, 'group journal');
end;
$$;

-- 6. Only the admin -----------------------------------------------------------------------------------

create function pg_temp.menu_calls() returns text[]
language sql
immutable
as $$ select array[
  format('select public.save_product(%L)', pg_temp.test_drink()),
  'select public.set_archived(p_kind := ''product'', p_id := ''latte'', p_archived := false)',
  'select public.move_product(p_id := ''latte'', p_dir := 1)',
  'select public.save_modifier(''{"group_id": "syrup", "name": {"ru": "db-check"}, "price": 150}'')',
  'select public.set_group_max(p_group := ''extra'', p_max := 2)'] $$;

do $$
declare
  v_role text;
  v_sql  text;
begin
  foreach v_role in array array['barista', 'kiosk', 'testkiosk'] loop
    perform pg_temp.act(v_role);
    foreach v_sql in array pg_temp.menu_calls() loop
      perform pg_temp.refused(v_sql, '42501', 'forbidden', v_role || ': ' || v_sql);
    end loop;
  end loop;
  perform pg_temp.act('anon');
  foreach v_sql in array pg_temp.menu_calls() loop
    perform pg_temp.refused(v_sql, '42501', 'permission denied for function', 'anon: ' || v_sql);
  end loop;
end;
$$;

-- Storage: a public bucket with the size and type limits; only the admin uploads, replaces and lists menu photos
select pg_temp.act('owner');
select pg_temp.eq((select (public, file_size_limit, allowed_mime_types) from storage.buckets where id = 'menu-photos'),
                  (true, 2097152::bigint, '{image/webp,image/jpeg}'::text[]), 'bucket');
do $$
declare
  v_role text;
begin
  foreach v_role in array array['barista', 'kiosk'] loop
    perform pg_temp.act(v_role);
    perform pg_temp.refused('insert into storage.objects (bucket_id, name) values (''menu-photos'', ''db-check.jpg'')',
                            '42501', 'new row violates row-level security policy', v_role || ' uploads a menu photo');
  end loop;
  perform pg_temp.act('admin');
  insert into storage.objects (bucket_id, name) values ('menu-photos', 'db-check.jpg');
  perform pg_temp.eq((select count(*) from storage.objects where name = 'db-check.jpg'), 1::bigint, 'admin lists the photo');
  update storage.objects set name = 'db-check-2.jpg' where name = 'db-check.jpg';
  perform pg_temp.act('barista');
  perform pg_temp.eq((select count(*) from storage.objects), 0::bigint, 'barista lists photos');
  update storage.objects set name = 'hacked.jpg' where bucket_id = 'menu-photos';
  perform pg_temp.act('owner');
  perform pg_temp.eq((select name from storage.objects), 'db-check-2.jpg', 'only the admin replaces');
end;
$$;

\echo menu.sql: all checks passed
rollback;
