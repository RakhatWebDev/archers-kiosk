-- «Заставка» in the admin: which drinks take turns on the kiosk's splash, which films come between them, in what order and
-- how often. One settings row, splash: null (as the build has it) or
--   {"drinks": [product id…], "films": [film id…], "off": [film id…], "every": 1…10}
-- films: every film the owner has seen, in his order; off: those switched off; every: a film after this many drinks.
-- The films themselves are files of the build (src/next/films.ts), so their ids are checked for their form only: a film
-- this database never heard of is skipped by a kiosk that does not have it. src/splash.ts reads the row.
--
-- Backward compatibility: a kiosk or an admin of an older build does not ask for this key; a new admin on a database
-- without this row says so and saves nothing (src/admin/Splash.tsx).

insert into public.settings (key, value) values ('splash', 'null');

alter table public.admin_events drop constraint admin_events_kind_check,
  add constraint admin_events_kind_check check (kind in ('price', 'available', 'pause', 'discount', 'product',
                                                         'modifier', 'group', 'hours', 'pin', 'telegram', 'healthcheck',
                                                         'order', 'splash'));

-- A list of different ids, 0 to p_max of them.
create function public.id_list(p jsonb, p_max int) returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) is distinct from 'array' then false
    else jsonb_array_length(p) <= p_max
         and not exists (select 1 from jsonb_array_elements(p) as t(e)
                          where jsonb_typeof(e) <> 'string' or e #>> '{}' !~ '^[a-z0-9][a-z0-9-]{0,59}$')
         and (select count(*) = count(distinct e) from jsonb_array_elements(p) as t(e)) end
$$;

create function public.set_splash(p_splash jsonb) returns void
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
    v_after := jsonb_build_object('drinks', p_splash -> 'drinks', 'films', p_splash -> 'films', 'off', p_splash -> 'off',
                                  'every', (p_splash ->> 'every')::numeric::int);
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
revoke execute on function public.id_list(jsonb, int) from public, anon, authenticated;
revoke execute on function public.set_splash(jsonb) from public, anon;
grant execute on function public.set_splash(jsonb) to authenticated;
