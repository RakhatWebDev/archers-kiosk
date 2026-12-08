-- Fixes from the whole-branch review (a new file: applied migrations are never edited).
--
-- 1. 20261209000100 turned a pause in force into hours_override {closed, until: null} and reset kiosk_paused to
--    false. An old cached kiosk reads only kiosk_paused (and place_order no longer answers «paused»), so it reopened
--    and took orders until the iPad loaded the new build. New clients and the new admin honour kiosk_paused as the
--    stronger pause («Снять паузу»), so the pause goes back where it was. Only when the closure is that conversion:
--    nobody has switched the hours by hand since (no 'hours'/'override' journal row).
-- 2. ops_tick: the «не на связи» alert counted silence while closed (a router off overnight alerted at the opening
--    minute); the day summary missed orders that arrived after it went out; the old «Пауза» counted as open.

update public.settings set value = 'true'
 where key = 'kiosk_paused'
   and (select value from public.settings where key = 'hours_override') = '{"kind": "closed", "until": null}'::jsonb
   and not exists (select 1 from public.admin_events where kind = 'hours' and ref = 'override');
update public.settings set value = 'null'
 where key = 'hours_override'
   and value = '{"kind": "closed", "until": null}'::jsonb
   and (select value from public.settings where key = 'kiosk_paused') = 'true'
   and not exists (select 1 from public.admin_events where kind = 'hours' and ref = 'override');

-- What ops_state 'summary' remembers of the day it summed up: the orders and their sum, to notice late ones.
create function public.summary_state(p_day date) returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('day', p_day, 'orders', count(*), 'total', coalesce(sum(total), 0))
    from public.orders where biz_day = p_day
$$;
revoke execute on function public.summary_state(date) from public, anon, authenticated;

-- Run by pg_cron every 5 minutes. Returns {messages: [{key, text}]}; unless p_dry it sends them and records what it
-- sent. p_device: the kiosk to watch (Task 4's heartbeat sends 'kiosk-1'; db-check watches its own device).
-- p_hours (dry runs only): the schedule to go by, with no override, so db-check never swaps the owner's settings under
-- the real cron tick.
--   offline  the kiosk unseen for 15 minutes of opening hours (silence while closed does not count: open now and 15
--            minutes ago), once until it is back; online when it is back. The old «Пауза» (kiosk_paused) counts as closed.
--   pending  its outbox non-empty for 10 minutes (once per episode, any time of day).
--   opening  the first open tick of a business day, if something is on the stop-list.
--   summary  once per business day: when it is closed again after its scheduled hours ended, or, for a day open up to
--            05:00 (24h, «до 05:00») or opened off schedule (orders that day), on the first tick of the next day.
--   summary_fix  the day's orders changed after its summary went out (an outbox flushed late, a guest who finished
--            after closing, «Работать дольше» after the summary): the summary again, marked «уточнено», on the next
--            closed tick of the same business day. place_order dates an order by its arrival, so nothing can join a
--            business day once the next one has begun.
create or replace function public.ops_tick(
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
  v_override jsonb := case when not v_test then (select value from public.settings where key = 'hours_override') end;
  v_paused   boolean := not v_test and coalesce((select value from public.settings where key = 'kiosk_paused') = 'true', false);
  v_open     boolean := not v_paused and public.hours_open(v_hours, v_override, p_now);
  -- open 15 minutes ago too: the alert needs 15 minutes of silence inside opening hours
  v_open_15  boolean := v_open and public.hours_open(v_hours, v_override, p_now - interval '15 minutes');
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
  v_sent     jsonb;
  v_orders   int;
  v_total    bigint;
begin
  -- a manual run and the cron run do not both send
  perform pg_advisory_xact_lock(hashtextextended('ops_tick', 0));
  select * into v_dev from public.devices where id = p_device;

  -- offline / online
  if v_dev.id is not null then
    v_state := (select value from public.ops_state where key = 'offline:' || p_device);
    if v_dev.last_seen < p_now - interval '15 minutes' then
      if v_open_15 and v_state is null then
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
      v_set := v_set || jsonb_build_object('summary', public.summary_state(v_day - 1));
    end if;
  end if;
  if (v_last_day is null or v_last_day < v_day) and not v_open and public.hours_valid(v_hours) then
    v_span := public.hours_span(v_hours -> 'days' -> (extract(isodow from v_day)::int - 1));
    if v_l >= v_span[2] then
      v_msgs := v_msgs || jsonb_build_object('key', 'summary', 'text', public.day_summary(v_day));
      v_set := v_set || jsonb_build_object('summary', public.summary_state(v_day));
    end if;
  end if;
  -- today's summary went out and orders of the day arrived since: once closed again, the corrected summary
  v_sent := (select value from public.ops_state where key = 'summary');
  if v_last_day = v_day and not v_open and v_sent ? 'orders' then
    select count(*), coalesce(sum(total), 0) into v_orders, v_total from public.orders where biz_day = v_day;
    if v_orders <> (v_sent ->> 'orders')::int or v_total <> (v_sent ->> 'total')::bigint then
      v_msgs := v_msgs || jsonb_build_object('key', 'summary_fix', 'text',
        regexp_replace(public.day_summary(v_day), '^([^\n]*)', '\1 (уточнено)'));
      v_set := v_set || jsonb_build_object('summary', public.summary_state(v_day));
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
