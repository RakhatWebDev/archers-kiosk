-- «Заставка» (20261225130000_splash.sql, 20261226000000_splash_own.sql) on a throwaway database, one transaction rolled back:
-- set_splash validates, saves and journals; null goes back to the build's own order; the owner's own films and photos, and their
-- bucket; the admin only; the kiosk reads it.

begin;
\ir _helpers.psql

create function pg_temp.splash() returns jsonb
language sql
stable
security definer
as $$ select value from public.settings where key = 'splash' $$;

create function pg_temp.journal() returns jsonb
language sql
stable
security definer
as $$ select coalesce(jsonb_agg(jsonb_build_object('actor', actor, 'ref', ref, 'before', before, 'after', after) order by id), '[]')
        from public.admin_events where kind = 'splash' $$;

select pg_temp.act('admin');
do $$
declare
  one jsonb := '{"drinks": ["latte", "raf"], "films": ["s-lukom", "puta"], "off": ["puta"], "every": 3}';
  two jsonb := '{"drinks": [], "films": [], "off": [], "every": 10}';
begin
  perform pg_temp.eq(pg_temp.splash(), 'null'::jsonb, 'as the build has it at first');
  perform public.set_splash(p_splash := one || '{"extra": 1}');
  perform pg_temp.eq(pg_temp.splash(), one, 'saved, without what is not its own');
  perform public.set_splash(p_splash := one);
  perform public.set_splash(p_splash := two);
  perform public.set_splash(p_splash := null);
  perform pg_temp.eq(pg_temp.splash(), 'null'::jsonb, 'back to the build''s order');
  perform pg_temp.eq(pg_temp.journal(), jsonb_build_array(
    jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'splash', 'before', null, 'after', one),
    jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'splash', 'before', one, 'after', two),
    jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'splash', 'before', two, 'after', null)), 'the journal: a repeat adds nothing');

  perform pg_temp.refused($q$ select public.set_splash('[]') $q$, '22023', 'invalid_input: splash', 'not an object');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"drinks": ["no-such"]}'), '22023', 'invalid_input: drinks', 'unknown drink');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"drinks": ["raf", "raf"]}'), '22023', 'invalid_input: drinks', 'a drink twice');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"drinks": "raf"}'), '22023', 'invalid_input: drinks', 'not a list');
  perform pg_temp.refused(format('select public.set_splash(%L)', one - 'drinks'), '22023', 'invalid_input: drinks', 'no drinks key');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"films": ["../x"]}'), '22023', 'invalid_input: films', 'not an id');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"off": ["qalqan"]}'), '22023', 'invalid_input: films', 'off is not among the films');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"films": [1]}'), '22023', 'invalid_input: films', 'not a text');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"every": 0}'), '22023', 'invalid_input: every', 'every 0');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"every": 2.5}'), '22023', 'invalid_input: every', 'every 2.5');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"every": "3"}'), '22023', 'invalid_input: every', 'every as a text');
  perform pg_temp.eq(jsonb_array_length(pg_temp.journal()), 3, 'a refusal changes nothing');
end;
$$;

-- The owner's own films and photos, among the build's
do $$
declare
  url  text  := 'https://ab.supabase.co/storage/v1/object/public/splash/';
  film jsonb := jsonb_build_object('id', 'own-a1', 'kind', 'video', 'name', 'Новый год', 'src', url || 'own-a1.mp4',
                                   'pic', url || 'own-a1-s.webp', 'secs', 14, 'at', '[50, 0]'::jsonb);
  shot jsonb := film || jsonb_build_object('id', 'own-b2', 'kind', 'photo', 'src', url || 'own-b2.webp', 'secs', 6, 'at', null);
  base jsonb := '{"drinks": ["raf"], "films": ["own-a1", "s-lukom", "own-b2"], "off": ["own-b2"], "every": 2}';
  mine jsonb := base || jsonb_build_object('own', jsonb_build_array(film, shot));
  bad  jsonb;
  many jsonb := (select jsonb_agg(film || jsonb_build_object('id', 'own-' || n)) from generate_series(1, 21) n);
begin
  perform public.set_splash(p_splash := base || jsonb_build_object('own', jsonb_build_array(film || '{"name": " Новый год ", "extra": 1}', shot)));
  perform pg_temp.eq(pg_temp.splash(), mine, 'kept with their own keys only');
  perform public.set_splash(p_splash := mine);
  perform pg_temp.eq(jsonb_array_length(pg_temp.journal()), 4, 'a repeat adds nothing');
  perform public.set_splash(p_splash := '{"drinks": [], "films": [], "off": [], "every": 1, "own": []}');
  perform pg_temp.eq(pg_temp.splash(), '{"drinks": [], "films": [], "off": [], "every": 1}'::jsonb, 'none: no such key');
  perform public.set_splash(p_splash := jsonb_build_object('drinks', '[]'::jsonb, 'off', '[]'::jsonb, 'every', 1, 'own', many - 20,
    'films', (select jsonb_agg('own-' || n) from generate_series(1, 20) n)));
  perform pg_temp.eq(jsonb_array_length(pg_temp.splash() -> 'own'), 20, 'as many as splash_own says');
  perform pg_temp.refused(format('select public.set_splash(%L)', jsonb_build_object('drinks', '[]'::jsonb, 'off', '[]'::jsonb, 'every', 1, 'own', many,
    'films', (select jsonb_agg('own-' || n) from generate_series(1, 21) n))), '22023', 'invalid_input: own', 'one more');
  perform public.set_splash(p_splash := null);

  foreach bad in array array[
    '{"id": "s-lukom"}', '{"id": "own-A"}', '{"id": null}', '{"kind": "gif"}', '{"kind": null}', '{"name": "  "}', '{"name": 5}',
    jsonb_build_object('name', repeat('я', 41)), '{"src": "https://example.com/own-a1.mp4"}', '{"src": null}',
    '{"src": "https://ab.supabase.co/storage/v1/object/public/menu-photos/a.webp"}', '{"pic": "own-a1-s.webp"}',
    '{"secs": 0}', '{"secs": 1000}', '{"secs": 2.5}', '{"secs": "14"}', '{"at": [50]}', '{"at": [50, 101]}', '{"at": [-1, 50]}',
    '{"at": [1.5, 50]}', '{"at": ["1", 50]}', '{"at": "50% 50%"}', '{"at": "null"}']::jsonb[] loop
    perform pg_temp.refused(format('select public.set_splash(%L)', base || jsonb_build_object('own', jsonb_build_array(film || bad, shot))),
                            '22023', 'invalid_input: own', bad::text);
  end loop;
  foreach bad in array array['{}', '"own-a1"', 'null', '[1, 2]', jsonb_build_array(film), jsonb_build_array(film, shot, shot),
                             jsonb_build_array(film, shot, shot || '{"id": "own-c3"}')]::jsonb[] loop
    perform pg_temp.refused(format('select public.set_splash(%L)', base || jsonb_build_object('own', bad)), '22023', 'invalid_input: own', left(bad::text, 80));
  end loop;
  perform pg_temp.refused(format('select public.set_splash(%L)', base), '22023', 'invalid_input: own', 'named among the films and not there');
  perform pg_temp.refused(format('select public.set_splash(%L)', base || jsonb_build_object('own', jsonb_build_array(film - 'at', shot))), '22023', 'invalid_input: own', 'no at');
end;
$$;

-- Their bucket: public, as big as a film from a phone, films and pictures only; the admin alone uploads, lists and deletes
select pg_temp.act('owner');
select pg_temp.eq((select (public, file_size_limit, allowed_mime_types) from storage.buckets where id = 'splash'),
                  (true, 52428800::bigint, '{video/mp4,video/quicktime,image/webp,image/jpeg}'::text[]), 'bucket');
do $$
declare
  v_role text;
begin
  foreach v_role in array array['barista', 'kiosk'] loop
    perform pg_temp.act(v_role);
    perform pg_temp.refused('insert into storage.objects (bucket_id, name) values (''splash'', ''own-a1.mp4'')',
                            '42501', 'new row violates row-level security policy', v_role || ' uploads to the splash');
  end loop;
  perform pg_temp.act('admin');
  insert into storage.objects (bucket_id, name) values ('splash', 'own-a1.mp4'), ('splash', 'own-b2.webp');
  delete from storage.objects where bucket_id = 'splash' and name = 'own-b2.webp';
  perform pg_temp.eq((select string_agg(name, ' ') from storage.objects where bucket_id = 'splash'), 'own-a1.mp4', 'the admin lists and deletes');
  perform pg_temp.act('barista');
  delete from storage.objects where bucket_id = 'splash';
  perform pg_temp.act('owner');
  perform pg_temp.eq((select count(*)::int from storage.objects where bucket_id = 'splash'), 1, 'nobody else deletes');
end;
$$;

select pg_temp.act('testkiosk');
do $$
begin
  perform pg_temp.eq((select count(*)::int from public.settings where key = 'splash'), 1, 'the kiosk reads it');
  perform pg_temp.refused($q$ select public.set_splash(null) $q$, '42501', 'forbidden', 'the kiosk does not write it');
end;
$$;
select pg_temp.act('barista');
do $$ begin perform pg_temp.refused($q$ select public.set_splash(null) $q$, '42501', 'forbidden', 'nor the barista'); end; $$;
select pg_temp.act('anon');
do $$ begin perform pg_temp.refused($q$ select public.set_splash(null) $q$, '42501', null, 'nor anyone'); end; $$;

\echo 'splash.sql: all checks passed'
rollback;
