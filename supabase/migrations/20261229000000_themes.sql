-- «Тема киоска» in the admin: the holiday themes, each with its switch and its days of the year. One settings row, themes:
-- null (as the build has it) or {"<theme>": {"on": true, "from": "12-15", "to": "01-14"}, …}, days as MM-DD, both included,
-- every year; from later than to means over the New Year. What a theme looks like is in the build (src/themes.ts), so a theme's
-- id is checked for its form only: a new theme needs no migration, and a kiosk skips one it does not have.
--
-- Backward compatibility: a kiosk or an admin of an older build does not ask for this key. A new kiosk on a database without
-- this row goes by the days of the build; a new admin says so and saves nothing (src/admin/Themes.tsx).

insert into public.settings (key, value) values ('themes', 'null');

alter table public.admin_events drop constraint admin_events_kind_check,
  add constraint admin_events_kind_check check (kind in ('price', 'available', 'pause', 'discount', 'product',
                                                         'modifier', 'group', 'hours', 'pin', 'telegram', 'healthcheck',
                                                         'order', 'splash', 'theme'));

-- A day of any year, MM-DD; 29 February is one.
create function public.is_year_day(p jsonb) returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) is distinct from 'string' or p #>> '{}' !~ '^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' then false
    else right(p #>> '{}', 2)::int <= (array[31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])[left(p #>> '{}', 2)::int] end
$$;

-- One theme's rule; null gives it back to the build. One admin_events row, none when nothing changes.
create function public.set_theme(p_theme text, p_rule jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_all    jsonb;
  v_before jsonb;
  v_after  jsonb;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_theme is null or p_theme !~ '^[a-z][a-z0-9-]{0,29}$' then
    raise exception 'invalid_input: theme' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_rule, 'null')) <> 'null' then
    if jsonb_typeof(p_rule) <> 'object' or jsonb_typeof(p_rule -> 'on') is distinct from 'boolean' then
      raise exception 'invalid_input: rule' using errcode = '22023';
    end if;
    if not public.is_year_day(p_rule -> 'from') or not public.is_year_day(p_rule -> 'to') then
      raise exception 'invalid_input: days' using errcode = '22023';
    end if;
    v_after := jsonb_build_object('on', p_rule -> 'on', 'from', p_rule -> 'from', 'to', p_rule -> 'to');
  end if;

  select case when jsonb_typeof(value) = 'object' then value else '{}' end into v_all from public.settings where key = 'themes' for update;
  v_before := v_all -> p_theme;
  if v_before is not distinct from v_after then
    return;
  end if;
  v_all := case when v_after is null then v_all - p_theme else v_all || jsonb_build_object(p_theme, v_after) end;
  if (select count(*) from jsonb_object_keys(v_all)) > 20 then
    raise exception 'invalid_input: theme' using errcode = '22023';
  end if;
  update public.settings set value = case when v_all = '{}' then 'null' else v_all end where key = 'themes';
  insert into public.admin_events (actor, kind, ref, before, after) values (auth.uid(), 'theme', 'theme:' || p_theme, v_before, v_after);
end;
$$;

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function public.is_year_day(jsonb) from public, anon, authenticated;
revoke execute on function public.set_theme(text, jsonb) from public, anon;
grant execute on function public.set_theme(text, jsonb) to authenticated;
