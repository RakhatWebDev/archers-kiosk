-- «Заставка»: the owner's own films and photos among those of the build. The admin puts the files into the bucket splash
-- (src/admin/ownFile.ts); the setting splash gets one more key, absent while there are none:
--   "own": [{"id": "own-…", "kind": "video" | "photo", "name": …, "src": …, "pic": …, "secs": …, "at": [x, y]}…]
-- src, pic: the public addresses of the file and of a small picture of it; secs: how long it goes; at: the point of it, in
-- percent, that stays in sight where the screen cuts its edges off, or null: it stands there whole. Every one of them stands
-- among films, like those of the build, so its place, its turn and «off» are the ones there are already.
--
-- Backward compatibility: a kiosk of an older build passes over the ids it does not know. An older admin that saves the
-- splash leaves the own ones out (the journal brings them back, their files stay). A new admin on a database without this
-- migration finds no setting splash_own and offers no upload.

-- How many of them there may be; that the row is there tells the admin that they are taken at all.
insert into public.settings (key, value) values ('splash_own', '20');

-- The list as it is kept, each with its seven keys and nothing else; null: it is not one.
create function public.splash_own(p jsonb, p_max int) returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) is distinct from 'array' then null
    when jsonb_array_length(p) > p_max
         or (select count(*) <> count(distinct e ->> 'id') from jsonb_array_elements(p) as t(e))
         or exists (select 1 from jsonb_array_elements(p) as t(e)
                     where (e ->> 'id' ~ '^own-[a-z0-9]{1,50}$'
                            and e ->> 'kind' in ('video', 'photo')
                            and jsonb_typeof(e -> 'name') = 'string' and char_length(btrim(e ->> 'name')) between 1 and 40
                            and e ->> 'src' ~ '^https?://[^\s/]+/storage/v1/object/public/splash/[^\s/?#]+$'
                            and e ->> 'pic' ~ '^https?://[^\s/]+/storage/v1/object/public/splash/[^\s/?#]+$'
                            and jsonb_typeof(e -> 'secs') = 'number' and e ->> 'secs' ~ '^[1-9][0-9]{0,2}$'
                            and (e -> 'at')::text ~ '^(null|\[(100|[1-9]?[0-9]), (100|[1-9]?[0-9])\])$') is not true)
      then null
    else (select coalesce(jsonb_agg(jsonb_build_object('id', e -> 'id', 'kind', e -> 'kind', 'name', btrim(e ->> 'name'),
                                                       'src', e -> 'src', 'pic', e -> 'pic', 'secs', e -> 'secs', 'at', e -> 'at')
                                    order by n), '[]')
            from jsonb_array_elements(p) with ordinality as t(e, n)) end
$$;

create or replace function public.set_splash(p_splash jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after  jsonb := 'null';
  v_own    jsonb;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_splash, 'null')) <> 'null' then
    if jsonb_typeof(p_splash) <> 'object' then
      raise exception 'invalid_input: splash' using errcode = '22023';
    end if;
    if not public.id_list(p_splash -> 'drinks', 40)
       or exists (select 1 from jsonb_array_elements_text(p_splash -> 'drinks') as t(id)
                   where not exists (select 1 from public.products p where p.id = t.id)) then
      raise exception 'invalid_input: drinks' using errcode = '22023';
    end if;
    if not public.id_list(p_splash -> 'films', 100) or not public.id_list(p_splash -> 'off', 100)
       or not (p_splash -> 'films') @> (p_splash -> 'off') then
      raise exception 'invalid_input: films' using errcode = '22023';
    end if;
    if jsonb_typeof(p_splash -> 'every') is distinct from 'number'
       or (p_splash ->> 'every')::numeric not in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10) then
      raise exception 'invalid_input: every' using errcode = '22023';
    end if;
    -- the own ones and the own-… names among the films are the same ones
    v_own := public.splash_own(coalesce(p_splash -> 'own', '[]'),
                               (select (value #>> '{}')::int from public.settings where key = 'splash_own'));
    if v_own is null
       or not (p_splash -> 'films') @> coalesce((select jsonb_agg(e -> 'id') from jsonb_array_elements(v_own) as t(e)), '[]')
       or (select count(*) from jsonb_array_elements_text(p_splash -> 'films') as t(id) where t.id like 'own-%')
          <> jsonb_array_length(v_own) then
      raise exception 'invalid_input: own' using errcode = '22023';
    end if;
    v_after := jsonb_build_object('drinks', p_splash -> 'drinks', 'films', p_splash -> 'films', 'off', p_splash -> 'off',
                                  'every', (p_splash ->> 'every')::numeric::int)
               || case when v_own = '[]' then '{}'::jsonb else jsonb_build_object('own', v_own) end;
  end if;

  select value into v_before from public.settings where key = 'splash' for update;
  if v_before is not distinct from v_after then
    return;
  end if;
  update public.settings set value = v_after where key = 'splash';
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'splash', 'splash', v_before, v_after);
end;
$$;

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function public.splash_own(jsonb, int) from public, anon, authenticated;

-- Storage: public read (the kiosk takes a film once and keeps it). 50 MB is what a free project allows for one file. A file
-- gets a new name every time, so nothing is replaced; what neither the setting nor the journal names is deleted.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('splash', 'splash', true, 52428800, '{video/mp4,video/quicktime,image/webp,image/jpeg}')
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

create policy "admin uploads to the splash" on storage.objects for insert to authenticated
  with check (bucket_id = 'splash' and (select public.app_role()) = 'admin');
create policy "admin lists the splash" on storage.objects for select to authenticated
  using (bucket_id = 'splash' and (select public.app_role()) = 'admin');
create policy "admin deletes from the splash" on storage.objects for delete to authenticated
  using (bucket_id = 'splash' and (select public.app_role()) = 'admin');
