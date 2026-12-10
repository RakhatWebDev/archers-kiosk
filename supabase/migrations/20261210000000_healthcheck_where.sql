-- «Настройки → Сторож» did not save: set_healthcheck_url (20261209000400_pilot.sql) emptied its table with a bare
-- `delete from public.healthcheck;`, and Supabase's pg-safeupdate refuses a DELETE without a WHERE on API requests
-- («DELETE requires a WHERE clause»). The plain Postgres of npm run test:sql has no safeupdate, so the tests passed.
-- Same function, the delete now says `where id` (the one row's id is always true), like staff_attempts' `where true`.
-- create or replace keeps the grants of the pilot migration.

create or replace function public.set_healthcheck_url(p_url text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url    text := nullif(btrim(p_url), '');
  v_before text;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_url !~ '^https://hc-ping\.com/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)?$' or length(v_url) > 200 then
    raise exception 'invalid_input: url' using errcode = '22023';
  end if;

  select url into v_before from public.healthcheck for update;
  if v_before is not distinct from v_url then
    return;
  end if;
  delete from public.healthcheck where id;
  if v_url is not null then
    insert into public.healthcheck (url) values (v_url);
  end if;
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'healthcheck', 'healthcheck_url', to_jsonb(v_before is not null), to_jsonb(v_url is not null));
end;
$$;
