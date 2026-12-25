-- Migration D (quality pass): orders the server refused become visible, Telegram messages are retried, and the RPCs
-- of the removed barista screen are gone. A new file: applied migrations are never edited.
--
-- 1. «Не сохранены сервером»: an order the kiosk accepted that the server did not store is a send_failed event with
--    the order's id (src/outbox.ts: the order itself in detail.order, or its JSON text in detail.order_json slices
--    numbered part/parts; after 5 other refusals only {reason}, while the order stays in the outbox). Counted per
--    order id, less those the server has stored since: in the day summary (only when there are any) and alerted once
--    per order by ops_tick, any time of day (at most 5 a tick and 20 a business day; the rest in one «И ещё N» line).
-- 2. Telegram: tg_send records every message in tg_messages; each ops_tick reads pg_net's answer and sends again what
--    Telegram did not take (non-2xx, timed out, error, or lost), at most 3 tries in all. A 2xx is never sent again.
--    The record holds the chat and the text, never the request URL (it holds the bot token): a retry builds the
--    request again from Vault.
-- 3. set_status, mark_seen and expire_unpaid: no client calls them since the barista screen was removed. Their cron
--    jobs go first; order status values and data stay as they are.
--
-- Backward compatibility: no function an old cached client calls changes its signature (tg_send, day_summary and
-- ops_tick are internal and keep theirs). The new admin reads the count from kiosk_events, which every database has.

-- The barista screen's RPCs ------------------------------------------------------------------------

-- A job that would call a dropped function fails every minute; none should exist (expire-unpaid was unscheduled in
-- 20261202125427), so this only guards against one added by hand.
select cron.unschedule(jobid) from cron.job
 where jobname = 'expire-unpaid' or command ~ '\m(set_status|mark_seen|expire_unpaid)\M';

drop function if exists public.set_status(uuid, text, text, boolean);
drop function if exists public.mark_seen(uuid[]);
drop function if exists public.expire_unpaid();

-- Telegram messages ---------------------------------------------------------------------------------

-- One row per message: tries = requests made for it (1..3); request_id = pg_net's id of the latest one; state:
-- sending (answer not judged yet), sent (a 2xx), failed (given up: kept for a look until pruned after 24 hours).
create table public.tg_messages (
  id         bigint generated always as identity primary key,
  chat       text not null,
  text       text not null,
  request_id bigint,
  tries      int not null default 1,
  state      text not null default 'sending' check (state in ('sending', 'sent', 'failed')),
  created_at timestamptz not null default now(),
  sent_at    timestamptz not null default now()    -- the latest try
);
create index on public.tg_messages (state) where state = 'sending';

-- No policies and no grants: only the functions below (as their owner) and the service role touch it.
alter table public.tg_messages enable row level security;
revoke all on public.tg_messages from anon, authenticated;
revoke all on sequence public.tg_messages_id_seq from anon, authenticated;

-- One request to the Bot API; its pg_net id, or null while the bot token (Vault) is missing.
create function public.tg_post(p_chat text, p_text text) returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_token text := (select decrypted_secret from vault.decrypted_secrets where name = 'telegram_bot_token' limit 1);
begin
  if coalesce(v_token, '') = '' then
    return null;
  end if;
  return net.http_post(url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
                       body := jsonb_build_object('chat_id', p_chat, 'text', p_text),
                       -- pg_net's 5 s default counts a slow but delivered send as timed out, and it would go again
                       timeout_milliseconds := 20000);
end;
$$;

-- Same signature and answer as in 20261209000100_hours_ops.sql, and the message is recorded for tg_retry.
-- CREATE OR REPLACE keeps its privileges (internal: no API role may call it).
create or replace function public.tg_send(p_text text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chat text := (select value #>> '{}' from public.settings where key = 'telegram_chat_id');
  v_id   bigint;
begin
  if coalesce(v_chat, '') = '' then
    return false;
  end if;
  v_id := public.tg_post(v_chat, p_text);
  if v_id is null then
    return false;
  end if;
  insert into public.tg_messages (chat, text, request_id) values (v_chat, p_text, v_id);
  return true;
end;
$$;

-- Run by ops_tick (not in a dry run): judges each message still sending by pg_net's answer, sends again what did
-- not get through, and forgets messages older than 24 hours.
--   (an answer only counts when stored after the try was made: pg_net's ids may be reused)
--   2xx (no error, not timed out)          sent, never again;
--   any other answer (429, 5xx, timeout)   again, unless it had 3 tries: then failed;
--   no answer while still queued, or for less than 10 minutes: wait;
--   no answer, not queued, after 10 minutes: lost, as a failed try;
--   not through and the latest try over an hour old (cron was down): failed without a new try, a late copy would
--     be stale.
-- While the bot token is missing nothing is sent and no try is counted.
create function public.tg_retry(p_now timestamptz) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_msg   public.tg_messages;
  v_code  int;
  v_out   boolean;
  v_error text;
  v_id    bigint;
begin
  for v_msg in select * from public.tg_messages where state = 'sending' order by id for update loop
    -- pg_net's ids start again after its tables are reset (a crash, a reinstall): an answer stored before this try
    -- was made belongs to another request (a minute's leeway for clock skew between the tick and pg_net's worker)
    select status_code, timed_out, error_msg into v_code, v_out, v_error
      from net._http_response
     where id = v_msg.request_id and created >= v_msg.sent_at - interval '1 minute'
     order by created desc limit 1;
    if found then
      if v_code between 200 and 299 and v_error is null and v_out is not true then
        update public.tg_messages set state = 'sent' where id = v_msg.id;
        continue;
      end if;
    elsif exists (select 1 from net.http_request_queue where id = v_msg.request_id)
          or v_msg.sent_at > p_now - interval '10 minutes' then
      continue;
    end if;

    -- not through: a 3rd try was the last, and a try over an hour old is not repeated (cron was down; a late copy
    -- would be stale, and with no answer it may even have been delivered)
    if v_msg.tries >= 3 or v_msg.sent_at < p_now - interval '1 hour' then
      update public.tg_messages set state = 'failed' where id = v_msg.id;
      continue;
    end if;
    v_id := public.tg_post(v_msg.chat, v_msg.text);
    if v_id is not null then
      update public.tg_messages set request_id = v_id, tries = tries + 1, sent_at = p_now where id = v_msg.id;
    end if;
  end loop;

  delete from public.tg_messages where created_at < p_now - interval '24 hours';
end;
$$;

-- Refused orders ------------------------------------------------------------------------------------

-- The order (place_order's arguments) a send_failed holds: detail.order, or the order_json slices joined when every
-- part 1..parts has come; null when there is none or it does not read.
create function public.refused_order(p_order uuid) returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_order jsonb := (select detail -> 'order' from public.kiosk_events
                     where kind = 'send_failed' and order_id = p_order and jsonb_typeof(detail -> 'order') = 'object'
                     order by id desc limit 1);
  v_text  text;
  v_count int;
  v_lo    int;
  v_hi    int;
  v_n_lo  int;
  v_n_hi  int;
begin
  if v_order is not null then
    return v_order;
  end if;
  -- the newest copy of each part
  select string_agg(s, '' order by p), count(*), min(p), max(p), min(n), max(n)
    into v_text, v_count, v_lo, v_hi, v_n_lo, v_n_hi
    from (select distinct on (p) p, n, s
            from (select (detail ->> 'part')::int as p, (detail ->> 'parts')::int as n, detail ->> 'order_json' as s, id
                    from public.kiosk_events
                   where kind = 'send_failed' and order_id = p_order
                     and jsonb_typeof(detail -> 'order_json') = 'string'
                     and jsonb_typeof(detail -> 'part') = 'number' and detail ->> 'part' ~ '^\d{1,4}$'
                     and jsonb_typeof(detail -> 'parts') = 'number' and detail ->> 'parts' ~ '^\d{1,4}$') as x
           order by p, id desc) as y;
  if v_count is null or v_lo <> 1 or v_hi <> v_count or v_n_lo <> v_n_hi or v_n_hi <> v_count then
    return null;
  end if;
  begin
    v_order := v_text::jsonb;
  exception when others then
    return null;
  end;
  return case when jsonb_typeof(v_order) = 'object' then v_order end;
end;
$$;

-- «⚠️ Заказ не сохранён сервером: №12, 2 230 ₸»; the number or the sum is left out when the event does not hold it.
create function public.refused_text(p_order jsonb) returns text
language sql
immutable
set search_path = ''
as $$
  select '⚠️ Заказ не сохранён сервером' || coalesce(': ' || nullif(concat_ws(', ',
    case when jsonb_typeof(p_order -> 'p_kiosk_no') = 'number' and p_order ->> 'p_kiosk_no' ~ '^\d{1,4}$'
         then '№' || (p_order ->> 'p_kiosk_no') end,
    case when jsonb_typeof(p_order -> 'p_expected_total') = 'number' and p_order ->> 'p_expected_total' ~ '^\d{1,9}$'
         then public.tenge_text((p_order ->> 'p_expected_total')::bigint) end), ''), '')
$$;

-- The per-tick queries of ops_tick and day_summary: send_failed events of the last day, and events of one order.
-- kiosk_events had no index but its primary key.
create index if not exists kiosk_events_kind_at_idx on public.kiosk_events (kind, at);
create index if not exists kiosk_events_order_id_idx on public.kiosk_events (order_id) where order_id is not null;

-- Orders refused by migration time were never alerted: they stay in the day summary, without a late alert.
insert into public.ops_state (key, value, at)
select distinct 'refused:' || e.order_id, '{"before_migration": true}'::jsonb, now()
  from public.kiosk_events e
 where e.kind = 'send_failed' and e.order_id is not null and e.at >= now() - interval '1 day'
on conflict (key) do nothing;

-- day_summary: the body of 20261209000100_hours_ops.sql plus «Не сохранены сервером: N» when N > 0. CREATE OR
-- REPLACE keeps its privileges (internal).
create or replace function public.day_summary(p_day date) returns text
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
  v_unsaved  int;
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
  -- refused that day and not stored since (on any day: an order left in the outbox may still get through)
  select count(distinct e.order_id) into v_unsaved
    from public.kiosk_events e
   where e.kind = 'send_failed' and e.order_id is not null and e.at >= v_from and e.at < v_from + interval '1 day'
     and not exists (select 1 from public.orders o where o.id = e.order_id);
  select count(*) into v_errors from public.kiosk_events
   where kind = 'client_error' and at >= v_from and at < v_from + interval '1 day';

  return format(E'📊 Итоги дня %s\nЗаказов: %s на %s\nСкидки: %s\nРасхождения цен: %s\nНе приняты на экране: %s%s\nОшибки киоска: %s',
                to_char(p_day, 'DD.MM'), v_count, public.tenge_text(v_sum), public.tenge_text(v_discount), v_mismatch,
                v_missed, case when v_unsaved > 0 then E'\nНе сохранены сервером: ' || v_unsaved else '' end, v_errors);
end;
$$;

-- ops_tick ------------------------------------------------------------------------------------------

-- The body of 20261209000200_review_fixes.sql with:
--   refused  an order the server did not store (send_failed with its id, in the last day, not in orders): once per
--            order, any time of day; state 'refused:<id>', forgotten after 2 days. An event whose order does not read
--            yet (slices still arriving, or only a reason) waits 15 minutes, then goes without the number and sum.
--            At most 5 such alerts a tick and 20 a business day (from 05:00 Almaty), oldest first: Telegram takes
--            about 20 messages a minute in a group, and a kiosk login can log send_failed events at will. The rest
--            of the tick go as one line «⚠️ И ещё N заказов не сохранены сервером» and count as alerted (they are
--            in the day summary). State {"at": first event, "alerted": true} for an alert of its own, {"at": …} for
--            one counted in that line.
--   and, when not a dry run, tg_retry first; a failing retry never stops the alerts.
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
  v_ref      record;
  v_order    jsonb;
  -- refused-order alerts this tick may still send: 5 a tick, 20 a business day
  v_room     int := greatest(0, least(5, 20 - (select count(*) from public.ops_state
                                                 where key like 'refused:%' and value @> '{"alerted": true}'
                                                   and at >= v_day::timestamp at time zone 'UTC')));
  v_more     int := 0;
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

  -- refused
  for v_ref in
    select e.order_id, min(e.at) as first_at
      from public.kiosk_events e
     where e.kind = 'send_failed' and e.order_id is not null
       and e.at >= p_now - interval '1 day' and e.at <= p_now
       and not exists (select 1 from public.orders o where o.id = e.order_id)
       and not exists (select 1 from public.ops_state s where s.key = 'refused:' || e.order_id)
     group by e.order_id
     order by min(e.at), e.order_id
  loop
    v_order := case when v_room > 0 or v_ref.first_at > p_now - interval '15 minutes'
                    then public.refused_order(v_ref.order_id) end;
    continue when v_order is null and v_ref.first_at > p_now - interval '15 minutes';
    if v_room > 0 then
      v_msgs := v_msgs || jsonb_build_object('key', 'refused', 'text', public.refused_text(v_order));
      v_set := v_set || jsonb_build_object('refused:' || v_ref.order_id,
                                           jsonb_build_object('at', v_ref.first_at, 'alerted', true));
      v_room := v_room - 1;
    else
      v_more := v_more + 1;
      v_set := v_set || jsonb_build_object('refused:' || v_ref.order_id, jsonb_build_object('at', v_ref.first_at));
    end if;
  end loop;
  if v_more > 0 then
    v_msgs := v_msgs || jsonb_build_object('key', 'refused_more', 'text',
      '⚠️ И ещё ' || v_more || case when v_more % 10 = 1 and v_more % 100 <> 11 then ' заказ не сохранён сервером'
                                   when v_more % 10 between 2 and 4 and v_more % 100 not between 12 and 14
                                     then ' заказа не сохранены сервером'
                                   else ' заказов не сохранены сервером' end);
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
    -- earlier messages first; pg_net's answers for them came in after the tick that sent them
    begin
      perform public.tg_retry(p_now);
    exception when others then
      raise warning 'tg_retry: % %', sqlstate, sqlerrm;
    end;
    for v_msg in select e from jsonb_array_elements(v_msgs) as t(e) loop
      perform public.tg_send(v_msg ->> 'text');
    end loop;
    delete from public.ops_state where key in (select k from jsonb_each(v_set) as t(k, v) where jsonb_typeof(v) = 'null');
    insert into public.ops_state (key, value, at)
    select k, v, p_now from jsonb_each(v_set) as t(k, v) where jsonb_typeof(v) <> 'null'
    on conflict (key) do update set value = excluded.value, at = excluded.at;
    -- refused orders older than the 1-day window can never come back
    delete from public.ops_state where key like 'refused:%' and at < p_now - interval '2 days';
  end if;
  return jsonb_build_object('messages', v_msgs);
end;
$$;

-- Privileges -------------------------------------------------------------------------------------

-- Internal: called only from tg_send / ops_tick, which run as their owner. Supabase's default privileges grant
-- EXECUTE to anon and authenticated too, so revoking from public alone is not enough.
revoke execute on function
  public.tg_post(text, text),
  public.tg_retry(timestamptz),
  public.refused_order(uuid),
  public.refused_text(jsonb)
  from public, anon, authenticated;
