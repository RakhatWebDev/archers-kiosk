-- Opening hours, the barista PIN on the kiosk, the kiosk's heartbeat with its outbox, and Telegram alerts sent by the
-- database itself (pg_cron → ops_tick() → pg_net → Bot API, the bot token in Vault).
--
-- The hours rules live in exactly two places that must stay equal: public.hours_open() / public.next_opening() here
-- and isOpen() / nextOpening() in src/hours.ts (see its doc comment). src/hours.vectors.json holds the cases both are
-- checked against (vitest for TS, scripts/db-check.ts for SQL). Missing or broken hours = always open, and an override
-- with an unknown kind or an unreadable until is ignored: a bad setting must not shut the kiosk.
--
-- Backward compatibility: an old cached kiosk calls heartbeat with 2 named arguments, which resolve to the new one
-- through its defaults, and still reads kiosk_paused (now always false: «Пауза» moved to hours_override). An old
-- cached admin's «Пауза» still writes kiosk_paused, which the new kiosk also honours (Task 4).

-- Settings ------------------------------------------------------------------------------------------

-- hours: 7 days (0 = Monday) × {mode: closed | open | 24h, from, to} in minutes since Almaty midnight.
-- hours_override: {kind: closed | open_until, until: timestamptz | null} or null. A pause in force becomes «closed
-- until cancelled», so applying this file does not open a paused kiosk.
insert into public.settings (key, value)
select 'hours', jsonb_build_object('days', (select jsonb_agg(jsonb_build_object('mode', '24h', 'from', 0, 'to', 0))
                                              from generate_series(1, 7)))
union all
select 'hours_override', case when (select value from public.settings where key = 'kiosk_paused') = 'true'
                              then '{"kind": "closed", "until": null}'::jsonb else 'null'::jsonb end
union all
select 'telegram_chat_id', 'null'::jsonb;

update public.settings set value = 'false' where key = 'kiosk_paused';

-- Hours rules ---------------------------------------------------------------------------------------

-- validateHours().ok in src/hours.ts.
create function public.hours_valid(p jsonb) returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_day  jsonb;
  v_from numeric;
  v_to   numeric;
begin
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p -> 'days') is distinct from 'array'
     or jsonb_array_length(p -> 'days') <> 7 then
    return false;
  end if;
  for v_day in select e from jsonb_array_elements(p -> 'days') as t(e) loop
    if jsonb_typeof(v_day) <> 'object' or jsonb_typeof(v_day -> 'mode') is distinct from 'string' then
      return false;
    end if;
    continue when v_day ->> 'mode' in ('closed', '24h');
    if v_day ->> 'mode' <> 'open' or jsonb_typeof(v_day -> 'from') is distinct from 'number'
       or jsonb_typeof(v_day -> 'to') is distinct from 'number' then
      return false;
    end if;
    v_from := (v_day ->> 'from')::numeric;
    v_to := (v_day ->> 'to')::numeric;
    if v_from <> trunc(v_from) or v_to <> trunc(v_to) or v_from < 300 or v_from >= 1440
       or not ((v_to > v_from and v_to <= 1440) or (v_to >= 0 and v_to <= 300)) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- A valid day's open interval in business-day minutes (05:00 = 300 … next 05:00 = 1740); null when closed.
create function public.hours_span(p_day jsonb) returns int[]
language sql
immutable
set search_path = ''
as $$
  select case p_day ->> 'mode'
    when '24h' then array[300, 1740]
    when 'open' then array[(p_day ->> 'from')::numeric::int,
                           (p_day ->> 'to')::numeric::int
                           + case when (p_day ->> 'to')::numeric > (p_day ->> 'from')::numeric then 0 else 1440 end]
  end
$$;

-- An ISO moment with its offset («2026-12-08T04:00:00+05:00», «…Z»), or null: anything else is unreadable rather than
-- left to the server's DateStyle and time zone. A bare «+05» is unreadable too, as for Date.parse on the kiosk.
create function public.iso_time(p text) returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if p !~ '^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:?\d\d)$' then
    return null;
  end if;
  return p::timestamptz;
exception when others then
  return null;
end;
$$;

-- overrideActive() in src/hours.ts: the override's kind while it holds at p_at, else null.
create function public.override_kind(p_override jsonb, p_at timestamptz) returns text
language sql
stable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_override) is distinct from 'object' or jsonb_typeof(p_override -> 'kind') is distinct from 'string'
         or p_override ->> 'kind' not in ('closed', 'open_until') then null
    when jsonb_typeof(p_override -> 'until') = 'null' then p_override ->> 'kind'
    when jsonb_typeof(p_override -> 'until') = 'string' and p_at < public.iso_time(p_override ->> 'until')
      then p_override ->> 'kind'
  end
$$;

-- isOpen() in src/hours.ts. p_hours null or broken = always open.
create function public.hours_open(p_hours jsonb, p_override jsonb, p_at timestamptz) returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_kind  text := public.override_kind(p_override, p_at);
  v_local timestamp := (p_at at time zone 'UTC') + interval '5 hours';
  v_day   date := (v_local - interval '5 hours')::date;
  v_l     int := floor(extract(epoch from v_local - v_day::timestamp) / 60);
  v_span  int[];
begin
  if p_at is null then
    return null;
  end if;
  if v_kind is not null then
    return v_kind = 'open_until';
  end if;
  if not public.hours_valid(p_hours) then
    return true;
  end if;
  v_span := public.hours_span(p_hours -> 'days' -> (extract(isodow from v_day)::int - 1));
  return v_span is not null and v_span[1] <= v_l and v_l < v_span[2];
end;
$$;

-- nextOpening() in src/hours.ts: the next moment after p_at when the schedule turns from closed to open; null when it
-- never does (always open, or no valid hours).
create function public.next_opening(p_hours jsonb, p_at timestamptz) returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_day  date := (p_at at time zone 'UTC')::date;   -- the business day: its 05:00 Almaty is 00:00 UTC
  v_dow  int := extract(isodow from v_day)::int - 1;
  v_d    int;
  v_span int[];
  v_prev int[];
  v_when timestamptz;
begin
  if p_at is null or not public.hours_valid(p_hours) then
    return null;
  end if;
  -- a weekly schedule repeats, so today's rule plus the next 7 days hold every opening there is
  for k in 0..7 loop
    v_d := (v_dow + k) % 7;
    v_span := public.hours_span(p_hours -> 'days' -> v_d);
    continue when v_span is null;
    -- opening right at 05:00 is no opening when the previous day's rule runs to 05:00
    v_prev := public.hours_span(p_hours -> 'days' -> ((v_d + 6) % 7));
    continue when v_span[1] = 300 and v_prev[2] is not distinct from 1740;
    v_when := ((v_day + k)::timestamp + make_interval(mins => v_span[1]) - interval '5 hours') at time zone 'UTC';
    if v_when > p_at then
      return v_when;
    end if;
  end loop;
  return null;
end;
$$;

-- set_hours, set_override -----------------------------------------------------------------------------

-- p_hours as validateHours() accepts it; stored as exactly {days: [{mode, from, to}]}.
create function public.set_hours(p_hours jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after  jsonb;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not coalesce(public.hours_valid(p_hours), false) then
    raise exception 'invalid_input: hours' using errcode = '22023';
  end if;

  -- a closed or 24h day keeps its whole-minute from/to, so the form can bring the times back
  v_after := jsonb_build_object('days', (
    select jsonb_agg(jsonb_build_object('mode', e ->> 'mode',
             'from', case when jsonb_typeof(e -> 'from') = 'number' and (e ->> 'from')::numeric between 0 and 1440
                               and (e ->> 'from')::numeric = trunc((e ->> 'from')::numeric)
                          then (e ->> 'from')::numeric::int else 0 end,
             'to', case when jsonb_typeof(e -> 'to') = 'number' and (e ->> 'to')::numeric between 0 and 1440
                             and (e ->> 'to')::numeric = trunc((e ->> 'to')::numeric)
                        then (e ->> 'to')::numeric::int else 0 end) order by n)
      from jsonb_array_elements(p_hours -> 'days') with ordinality as t(e, n)));

  select value into v_before from public.settings where key = 'hours' for update;
  update public.settings set value = v_after where key = 'hours';
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'hours', 'hours', v_before, v_after);
end;
$$;

-- The one writer of hours_override, for set_override (admin) and staff_set_override (PIN, p_via = 'pin').
-- p_override: null cancels; {kind: 'closed', until: ISO | null (until cancelled)}; {kind: 'open_until', until: ISO}.
-- until at most 8 days ahead: the next opening always is (today's rule plus 7 days), and a forgotten button must not
-- hold for weeks. A PIN row's `after` is the override plus "via": "pin" ({"via": "pin"} alone for a cancel).
create function public.write_override(p_override jsonb, p_via text) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_kind   text;
  v_until  timestamptz;
  v_value  jsonb := 'null';
  v_before jsonb;
begin
  if p_override is not null and jsonb_typeof(p_override) <> 'null' then
    v_kind := case when jsonb_typeof(p_override) = 'object' and jsonb_typeof(p_override -> 'kind') = 'string'
                   then p_override ->> 'kind' end;
    if v_kind is null or v_kind not in ('closed', 'open_until') then
      raise exception 'invalid_input: override' using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(p_override -> 'until'), 'null') <> 'null' then
      v_until := case when jsonb_typeof(p_override -> 'until') = 'string' then public.iso_time(p_override ->> 'until') end;
      -- «Работать дольше» is the next occurrence of a time, so a day at most even from a tampered client
      if v_until is null or v_until > now() + interval '8 days'
         or v_kind = 'open_until' and v_until > now() + interval '24 hours' then
        raise exception 'invalid_input: until' using errcode = '22023';
      end if;
    elsif v_kind = 'open_until' then
      -- «Работать дольше» always ends: the kiosk must not stay open all night from a forgotten button
      raise exception 'invalid_input: until' using errcode = '22023';
    end if;
    v_value := jsonb_build_object('kind', v_kind, 'until', v_until);
  end if;

  select value into v_before from public.settings where key = 'hours_override' for update;
  update public.settings set value = v_value where key = 'hours_override';
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'hours', 'override', nullif(v_before, 'null'),
          case when p_via is null then nullif(v_value, 'null')
               else coalesce(nullif(v_value, 'null'), '{}') || jsonb_build_object('via', p_via) end);
end;
$$;

create function public.set_override(p_override jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.write_override(p_override, null);
end;
$$;

-- Staff PIN -----------------------------------------------------------------------------------------

-- One row. bcrypt: what the server checks. local: PBKDF2-SHA256 {salt, iterations, hash} (base64) made by the admin
-- client, so the kiosk can open the staff screen offline; only the kiosk role reads it (staff_pin_local), never
-- through settings, which every role reads.
create table public.staff_pin (
  id     boolean primary key default true check (id),
  bcrypt text not null,
  local  jsonb not null
);

-- Wrong PINs per kiosk user: 5 within a minute of each other lock the PIN for a minute.
create table public.staff_attempts (
  kiosk_user uuid primary key,
  fails      int not null,
  last       timestamptz not null
);

-- No policies and no grants: only these functions (as their owner) and the service role touch them.
alter table public.staff_pin enable row level security;
alter table public.staff_attempts enable row level security;
revoke all on public.staff_pin, public.staff_attempts from anon, authenticated;

create function public.set_staff_pin(p_pin text, p_local jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_pin is null or p_pin !~ '^\d{4,6}$' then
    raise exception 'invalid_input: pin' using errcode = '22023';
  end if;
  if jsonb_typeof(p_local) is distinct from 'object'
     or jsonb_typeof(p_local -> 'salt') is distinct from 'string' or p_local ->> 'salt' !~ '^[A-Za-z0-9+/]{8,200}={0,2}$'
     or jsonb_typeof(p_local -> 'hash') is distinct from 'string' or p_local ->> 'hash' !~ '^[A-Za-z0-9+/]{8,200}={0,2}$'
     or jsonb_typeof(p_local -> 'iterations') is distinct from 'number' or p_local ->> 'iterations' !~ '^\d{1,8}$'
     or (p_local ->> 'iterations')::int not between 100000 and 10000000 then
    raise exception 'invalid_input: local' using errcode = '22023';
  end if;

  insert into public.staff_pin (id, bcrypt, local)
  values (true, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
          jsonb_build_object('salt', p_local ->> 'salt', 'iterations', (p_local ->> 'iterations')::int,
                             'hash', p_local ->> 'hash'))
  on conflict (id) do update set bcrypt = excluded.bcrypt, local = excluded.local;
  -- a new PIN starts with a clean slate
  delete from public.staff_attempts where true;

  -- never the PIN, nor its hashes
  insert into public.admin_events (actor, kind, ref) values (auth.uid(), 'pin', 'pin');
end;
$$;

create function public.staff_pin_local() returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select local from public.staff_pin);
end;
$$;

-- 'ok' | 'pin' (wrong, or no PIN set) | 'pin_locked'. It answers instead of raising: an exception would roll back
-- the counted failure with everything else, and the lock would never come.
create function public.staff_check(p_pin text) returns text
language plpgsql
set search_path = ''
as $$
declare
  v_fails int;
  v_last  timestamptz;
  v_hash  text := (select bcrypt from public.staff_pin);
begin
  insert into public.staff_attempts (kiosk_user, fails, last) values (auth.uid(), 0, now())
  on conflict (kiosk_user) do nothing;
  select fails, last into v_fails, v_last from public.staff_attempts where kiosk_user = auth.uid() for update;
  -- a minute without a wrong PIN ends a lock and forgets earlier failures
  if v_last < now() - interval '1 minute' then
    v_fails := 0;
  end if;
  if v_fails >= 5 then
    return 'pin_locked';
  end if;

  if v_hash is not null and p_pin is not null and extensions.crypt(p_pin, v_hash) = v_hash then
    delete from public.staff_attempts where kiosk_user = auth.uid();
    return 'ok';
  end if;
  v_fails := v_fails + 1;
  update public.staff_attempts set fails = v_fails, last = now() where kiosk_user = auth.uid();
  return case when v_fails >= 5 then 'pin_locked' else 'pin' end;
end;
$$;

-- The kiosk's staff screen. Each answers {status: 'ok' | 'pin' | 'pin_locked'}; bad input is 22023 as elsewhere.
-- Journal actor = the kiosk user, with "via": "pin" in `after`.
create function public.staff_set_available(p_pin text, p_kind text, p_id text, p_available boolean) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_status := public.staff_check(p_pin);
  if v_status <> 'ok' then
    return jsonb_build_object('status', v_status);
  end if;
  if p_available is null then
    raise exception 'invalid_input: available' using errcode = '22023';
  end if;

  -- set_available's effect
  if p_kind = 'product' then
    update public.products set available = p_available where id = p_id;
  elsif p_kind = 'modifier' then
    update public.modifiers set available = p_available where id = p_id;
  else
    raise exception 'invalid_input: kind' using errcode = '22023';
  end if;
  if not found then
    raise exception 'invalid_input: id' using errcode = '22023';
  end if;

  insert into public.admin_events (actor, kind, ref, after)
  values (auth.uid(), 'available', p_kind || ':' || p_id, jsonb_build_object('available', p_available, 'via', 'pin'));
  return jsonb_build_object('status', 'ok');
end;
$$;

create function public.staff_set_override(p_pin text, p_override jsonb) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_status := public.staff_check(p_pin);
  if v_status <> 'ok' then
    return jsonb_build_object('status', v_status);
  end if;
  perform public.write_override(p_override, 'pin');
  return jsonb_build_object('status', 'ok');
end;
$$;

-- Heartbeat -----------------------------------------------------------------------------------------

-- pending: jobs in the kiosk's outbox; pending_since: when it last went from 0 to more; last_error: the kiosk's last
-- client_error. ops_tick reads them.
alter table public.devices
  add column pending int,
  add column pending_since timestamptz,
  add column last_error timestamptz;

-- Dropped first: a second heartbeat beside the 2-argument one would be an overload PostgREST cannot choose between.
-- An old kiosk (no p_pending, no p_error) leaves the three columns as they are.
drop function public.heartbeat(text, text);

create function public.heartbeat(
  p_device text,
  p_version text,
  p_pending int default null,
  p_error timestamptz default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() not in ('kiosk', 'barista') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(char_length(p_device), 0) not between 1 and 40 or char_length(p_version) > 40 then
    raise exception 'invalid_input: device' using errcode = '22023';
  end if;
  if p_pending not between 0 and 100000 then
    raise exception 'invalid_input: pending' using errcode = '22023';
  end if;

  insert into public.devices as d (id, kind, last_seen, app_version, pending, pending_since, last_error)
  values (p_device, public.app_role(), now(), p_version, p_pending, case when p_pending > 0 then now() end,
          -- a device clock ahead of the server must not leave an error «from the future»
          case when p_error is not null then least(p_error, now()) end)
  on conflict (id) do update set
    kind          = excluded.kind,
    last_seen     = excluded.last_seen,
    app_version   = excluded.app_version,
    pending       = coalesce(excluded.pending, d.pending),
    pending_since = case when excluded.pending is null then d.pending_since
                         when excluded.pending = 0 then null
                         when coalesce(d.pending, 0) = 0 then now()
                         else coalesce(d.pending_since, now()) end,
    last_error    = greatest(excluded.last_error, d.last_error);
end;
$$;

-- Telegram ------------------------------------------------------------------------------------------

-- Sends one message to the group; false (and nothing sent) while the bot token (Vault, telegram_bot_token) or the
-- chat id is missing. pg_net posts after the transaction commits.
create function public.tg_send(p_text text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := (select decrypted_secret from vault.decrypted_secrets where name = 'telegram_bot_token' limit 1);
  v_chat  text := (select value #>> '{}' from public.settings where key = 'telegram_chat_id');
begin
  if coalesce(v_token, '') = '' or coalesce(v_chat, '') = '' then
    return false;
  end if;
  perform net.http_post(url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
                        body := jsonb_build_object('chat_id', v_chat, 'text', p_text));
  return true;
end;
$$;

-- p_chat: the group's chat id (a supergroup's starts with -100); null or '' clears it.
create function public.set_telegram_chat(p_chat text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chat   text := nullif(btrim(p_chat), '');
  v_before jsonb;
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_chat !~ '^-?\d{5,20}$' then
    raise exception 'invalid_input: chat' using errcode = '22023';
  end if;

  select value into v_before from public.settings where key = 'telegram_chat_id' for update;
  update public.settings set value = coalesce(to_jsonb(v_chat), 'null') where key = 'telegram_chat_id';
  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'telegram', 'telegram_chat_id', nullif(v_before, 'null'), to_jsonb(v_chat));
end;
$$;

-- «Отправить тест»: says what is missing, so the admin can tell the owner what to add.
create function public.tg_test() returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.tg_send('Тест: киоск Archer''s Coffee подключён');
  return jsonb_build_object(
    'token', exists (select 1 from vault.decrypted_secrets where name = 'telegram_bot_token'
                     and coalesce(decrypted_secret, '') <> ''),
    'chat', coalesce((select value #>> '{}' from public.settings where key = 'telegram_chat_id'), '') <> '');
end;
$$;

-- ops_tick ------------------------------------------------------------------------------------------

-- What has been sent, so every alert goes out once: 'offline:<device>' and 'pending:<device>' while their episode
-- lasts, 'opening' and 'summary' = {day} of the last business day handled.
create table public.ops_state (
  key   text primary key,
  value jsonb,
  at    timestamptz
);
alter table public.ops_state enable row level security;
revoke all on public.ops_state from anon, authenticated;

-- «45 670 ₸»
create function public.tenge_text(p bigint) returns text
language sql
immutable
set search_path = ''
as $$ select regexp_replace(p::text, '(\d)(?=(\d{3})+$)', '\1 ', 'g') || ' ₸' $$;

-- The day summary, counted like report() in src/adminMath.ts: every order of the business day, what the guests saved
-- on discounts, price mismatches, Shows nobody accepted (less those accepted later) and kiosk errors.
create function public.day_summary(p_day date) returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from     timestamptz := p_day::timestamp at time zone 'UTC';   -- 05:00 Almaty
  v_count    int;
  v_sum      bigint;
  v_mismatch int;
  v_discount bigint;
  v_missed   int;
  v_errors   int;
begin
  select count(*), coalesce(sum(total), 0), count(*) filter (where price_mismatch)
    into v_count, v_sum, v_mismatch
    from public.orders where biz_day = p_day;
  select coalesce(sum((i.base_price - public.discounted(i.base_price, i.discount_pct)) * i.qty), 0) into v_discount
    from public.order_items i join public.orders o on o.id = i.order_id
   where o.biz_day = p_day and i.discount_pct > 0 and i.base_price is not null;
  select count(distinct e.order_id) filter (where e.order_id is not null
           and not exists (select 1 from public.orders o where o.id = e.order_id and o.biz_day = p_day))
         + count(*) filter (where e.order_id is null)
    into v_missed
    from public.kiosk_events e
   where e.kind = 'not_accepted' and e.at >= v_from and e.at < v_from + interval '1 day';
  select count(*) into v_errors from public.kiosk_events
   where kind = 'client_error' and at >= v_from and at < v_from + interval '1 day';

  return format(E'📊 Итоги дня %s\nЗаказов: %s на %s\nСкидки: %s\nРасхождения цен: %s\nНе приняты на экране: %s\nОшибки киоска: %s',
                to_char(p_day, 'DD.MM'), v_count, public.tenge_text(v_sum), public.tenge_text(v_discount), v_mismatch,
                v_missed, v_errors);
end;
$$;

-- Run by pg_cron every 5 minutes. Returns {messages: [{key, text}]}; unless p_dry it sends them and records what it
-- sent. p_device: the kiosk to watch (Task 4's heartbeat sends 'kiosk-1'; db-check watches its own device).
-- p_hours (dry runs only): the schedule to go by, with no override, so db-check never swaps the owner's settings under
-- the real cron tick.
--   offline  the kiosk unseen for 15 minutes while open (once until it is back); online when it is back.
--   pending  its outbox non-empty for 10 minutes (once per episode, any time of day).
--   opening  the first open tick of a business day, if something is on the stop-list.
--   summary  once per business day: when it is closed again after its scheduled hours ended, or, for a day open up to
--            05:00 (24h, «до 05:00») or opened off schedule (orders that day), on the first tick of the next day.
create function public.ops_tick(
  p_now timestamptz default now(),
  p_dry boolean default false,
  p_device text default 'kiosk-1',
  p_hours jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_test     boolean := p_dry and p_hours is not null;
  v_hours    jsonb := case when v_test then p_hours else (select value from public.settings where key = 'hours') end;
  v_open     boolean := public.hours_open(v_hours, case when not v_test
                          then (select value from public.settings where key = 'hours_override') end, p_now);
  v_local    timestamp := (p_now at time zone 'UTC') + interval '5 hours';
  v_day      date := (v_local - interval '5 hours')::date;
  v_l        int := floor(extract(epoch from v_local - v_day::timestamp) / 60);
  v_dev      public.devices;
  v_state    jsonb;
  v_last_day date;
  v_span     int[];
  v_off      text;
  v_msgs     jsonb := '[]';
  v_set      jsonb := '{}';    -- ops_state rows to write, key → value (json null = delete)
  v_msg      jsonb;
begin
  -- a manual run and the cron run do not both send
  perform pg_advisory_xact_lock(hashtextextended('ops_tick', 0));
  select * into v_dev from public.devices where id = p_device;

  -- offline / online
  if v_dev.id is not null then
    v_state := (select value from public.ops_state where key = 'offline:' || p_device);
    if v_dev.last_seen < p_now - interval '15 minutes' then
      if v_open and v_state is null then
        v_msgs := v_msgs || jsonb_build_object('key', 'offline', 'text',
          '⚠️ Киоск не на связи с ' || to_char((v_dev.last_seen at time zone 'UTC') + interval '5 hours', 'HH24:MI'));
        v_set := v_set || jsonb_build_object('offline:' || p_device, jsonb_build_object('since', v_dev.last_seen));
      end if;
    elsif v_state is not null then
      v_msgs := v_msgs || jsonb_build_object('key', 'online', 'text', '✅ Киоск снова на связи');
      v_set := v_set || jsonb_build_object('offline:' || p_device, null);
    end if;

    -- pending
    v_state := (select value from public.ops_state where key = 'pending:' || p_device);
    if v_dev.pending > 0 and v_dev.pending_since < p_now - interval '10 minutes' then
      if (v_state ->> 'since')::timestamptz is distinct from v_dev.pending_since then
        v_msgs := v_msgs || jsonb_build_object('key', 'pending', 'text', '⚠️ Неотправленные заказы: ' || v_dev.pending);
        v_set := v_set || jsonb_build_object('pending:' || p_device, jsonb_build_object('since', v_dev.pending_since));
      end if;
    elsif coalesce(v_dev.pending, 0) = 0 and v_state is not null then
      v_set := v_set || jsonb_build_object('pending:' || p_device, null);
    end if;
  end if;

  -- opening
  v_last_day := (select (value ->> 'day')::date from public.ops_state where key = 'opening');
  if v_open and v_last_day is distinct from v_day then
    v_set := v_set || jsonb_build_object('opening', jsonb_build_object('day', v_day));
    select string_agg(n, ', ' order by g, s, i) into v_off from (
      select name ->> 'ru', 1, sort, id from public.products where not available and not archived
      union all
      select name ->> 'ru', 2, sort, id from public.modifiers where not available and not archived
    ) as x(n, g, s, i);
    if v_off is not null then
      v_msgs := v_msgs || jsonb_build_object('key', 'opening', 'text', '☕ Открылись. Сегодня нет: ' || v_off);
    end if;
  end if;

  -- summary
  v_last_day := (select (value ->> 'day')::date from public.ops_state where key = 'summary');
  if v_last_day is null or v_last_day < v_day - 1 then
    -- yesterday ran to 05:00 or was opened off schedule; a broken schedule counts as 24h
    v_span := case when public.hours_valid(v_hours)
                   then public.hours_span(v_hours -> 'days' -> (extract(isodow from v_day - 1)::int - 1))
                   else array[300, 1740] end;
    if v_span is not null or exists (select 1 from public.orders where biz_day = v_day - 1) then
      v_msgs := v_msgs || jsonb_build_object('key', 'summary', 'text', public.day_summary(v_day - 1));
      v_set := v_set || jsonb_build_object('summary', jsonb_build_object('day', v_day - 1));
    end if;
  end if;
  if (v_last_day is null or v_last_day < v_day) and not v_open and public.hours_valid(v_hours) then
    v_span := public.hours_span(v_hours -> 'days' -> (extract(isodow from v_day)::int - 1));
    if v_l >= v_span[2] then
      v_msgs := v_msgs || jsonb_build_object('key', 'summary', 'text', public.day_summary(v_day));
      v_set := v_set || jsonb_build_object('summary', jsonb_build_object('day', v_day));
    end if;
  end if;

  if not p_dry then
    for v_msg in select e from jsonb_array_elements(v_msgs) as t(e) loop
      perform public.tg_send(v_msg ->> 'text');
    end loop;
    delete from public.ops_state where key in (select k from jsonb_each(v_set) as t(k, v) where jsonb_typeof(v) = 'null');
    insert into public.ops_state (key, value, at)
    select k, v, p_now from jsonb_each(v_set) as t(k, v) where jsonb_typeof(v) <> 'null'
    on conflict (key) do update set value = excluded.value, at = excluded.at;
  end if;
  return jsonb_build_object('messages', v_msgs);
end;
$$;

-- Extensions and schedule ---------------------------------------------------------------------------

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Unschedule first, so running this again replaces the job instead of adding a second one.
select cron.unschedule(jobid) from cron.job where jobname = 'ops_tick';
select cron.schedule('ops_tick', '*/5 * * * *', 'select public.ops_tick()');

-- Privileges -------------------------------------------------------------------------------------

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
-- hours_open/next_opening and the pure helpers they call run as the caller: db-check calls them as a signed-in user.
revoke execute on function
  public.hours_valid(jsonb),
  public.hours_span(jsonb),
  public.iso_time(text),
  public.override_kind(jsonb, timestamptz),
  public.hours_open(jsonb, jsonb, timestamptz),
  public.next_opening(jsonb, timestamptz),
  public.set_hours(jsonb),
  public.set_override(jsonb),
  public.set_staff_pin(text, jsonb),
  public.staff_pin_local(),
  public.staff_set_available(text, text, text, boolean),
  public.staff_set_override(text, jsonb),
  public.heartbeat(text, text, int, timestamptz),
  public.set_telegram_chat(text),
  public.tg_test()
  from public, anon;
grant execute on function
  public.hours_valid(jsonb),
  public.hours_span(jsonb),
  public.iso_time(text),
  public.override_kind(jsonb, timestamptz),
  public.hours_open(jsonb, jsonb, timestamptz),
  public.next_opening(jsonb, timestamptz),
  public.set_hours(jsonb),
  public.set_override(jsonb),
  public.set_staff_pin(text, jsonb),
  public.staff_pin_local(),
  public.staff_set_available(text, text, text, boolean),
  public.staff_set_override(text, jsonb),
  public.heartbeat(text, text, int, timestamptz),
  public.set_telegram_chat(text),
  public.tg_test()
  to authenticated;

-- Internal: called only from the functions above, which run as their owner.
revoke execute on function
  public.write_override(jsonb, text),
  public.staff_check(text),
  public.tg_send(text),
  public.tenge_text(bigint),
  public.day_summary(date)
  from public, anon, authenticated;

-- ops_tick: pg_cron runs it as the owner; only the service role may call it otherwise (db-check's dry run).
revoke execute on function public.ops_tick(timestamptz, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.ops_tick(timestamptz, boolean, text, jsonb) to service_role;
