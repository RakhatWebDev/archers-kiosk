-- Operations: order status with undo, seen marks, unpaid expiry (pg_cron), stop-list, prices, pause,
-- device heartbeat, server time and the kiosk failure log. Each function checks the caller's role
-- (app_metadata, via app_role()) and is the only way its table changes; 42501 = wrong role, 22023 = bad input.

-- Order status -------------------------------------------------------------------------------------

-- p_to: preparing | ready | done | cancelled | back. Returns the order row.
-- 'back' undoes the newest change, clearing what it set; from done/cancelled/expired only for 30 minutes.
-- One step only: 'back' right after 'back' is refused, so a double tap, a retry or two baristas at once
-- cannot undo a second change.
create function public.set_status(
  p_order uuid,
  p_to text,
  p_reason text default null,
  p_refund boolean default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_from  text;
  v_event public.order_events;
begin
  if public.app_role() not in ('barista', 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Two baristas, or a barista and the expiry job, change one order one after the other.
  select * into v_order from public.orders where id = p_order for update;
  if not found then
    raise exception 'invalid_input: order' using errcode = '22023';
  end if;
  v_from := v_order.status;

  if p_to = 'back' then
    -- no row (a fresh order) leaves every field null, so the test below refuses it
    select * into v_event from public.order_events where order_id = p_order order by id desc limit 1;
    if v_event.id is null or v_event.note is not distinct from 'back' or v_event.to_status <> v_from
       or (v_from in ('done', 'cancelled', 'expired') and v_order.status_at < now() - interval '30 minutes') then
      raise exception 'bad_transition' using errcode = '22023';
    end if;

    update public.orders set
      status        = v_event.from_status,
      status_at     = now(),
      paid_at       = case when v_from = 'preparing' then null else paid_at end,
      ready_at      = case when v_from = 'ready' then null else ready_at end,
      done_at       = case when v_from = 'done' then null else done_at end,
      cancel_reason = case when v_from = 'cancelled' then null else cancel_reason end,
      refund        = case when v_from = 'cancelled' then null else refund end
    where id = p_order
    returning * into v_order;

  elsif (v_from, p_to) in (('unpaid', 'preparing'), ('unpaid', 'cancelled'), ('preparing', 'ready'),
                           ('preparing', 'cancelled'), ('ready', 'done')) then
    if p_to = 'cancelled' and (p_reason is null or p_reason not in ('no_show', 'out_of_stock', 'mistake')) then
      raise exception 'invalid_input: reason' using errcode = '22023';
    end if;

    update public.orders set
      status        = p_to,
      status_at     = now(),
      paid_at       = case when p_to = 'preparing' then now() else paid_at end,
      ready_at      = case when p_to = 'ready' then now() else ready_at end,
      done_at       = case when p_to = 'done' then now() else done_at end,
      cancel_reason = case when p_to = 'cancelled' then p_reason else cancel_reason end,
      -- only a paid order has money to give back
      refund        = case when p_to = 'cancelled' and v_from = 'preparing' then coalesce(p_refund, false)
                           else refund end
    where id = p_order
    returning * into v_order;

  else
    raise exception 'bad_transition' using errcode = '22023';
  end if;

  insert into public.order_events (order_id, actor, from_status, to_status, note)
  values (p_order, auth.uid(), v_from, v_order.status, case when p_to = 'back' then 'back' end);

  return to_jsonb(v_order);
end;
$$;

-- The barista screen marks orders it has shown; returns how many were not marked before.
create function public.mark_seen(p_ids uuid[]) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if public.app_role() not in ('barista', 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.orders set seen_at = now() where id = any(p_ids) and seen_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Unpaid expiry ------------------------------------------------------------------------------------

-- Counted from status_at, not created_at: an order brought back with «Вернуть» (set_status 'back') gets a fresh
-- window instead of expiring again on the next run. Returns how many orders expired.
create function public.expire_unpaid() returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  with expired as (
    update public.orders set status = 'expired', status_at = now()
     where status = 'unpaid'
       and status_at < now() - make_interval(
             mins => (select value::int from public.settings where key = 'unpaid_expire_min'))
    returning id
  )
  insert into public.order_events (order_id, actor, from_status, to_status)
  select id, null, 'unpaid', 'expired' from expired;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The per-minute expiry scan reads only unpaid orders.
create index on public.orders (status_at) where status = 'unpaid';

create extension if not exists pg_cron with schema pg_catalog;

-- Unschedule first, so running this again replaces the job instead of adding a second one.
select cron.unschedule(jobid) from cron.job where jobname = 'expire-unpaid';
select cron.schedule('expire-unpaid', '* * * * *', $$select public.expire_unpaid()$$);

-- Stop-list, prices, pause ------------------------------------------------------------------------

-- p_kind: product | modifier.
create function public.set_available(p_kind text, p_id text, p_available boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() not in ('barista', 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_available is null then
    raise exception 'invalid_input: available' using errcode = '22023';
  end if;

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
  values (auth.uid(), 'available', p_kind || ':' || p_id, to_jsonb(p_available));
end;
$$;

-- p_kind: size (p_id = product_sizes.id as text) | modifier. Whole tenge, 0–100000.
create function public.set_price(p_kind text, p_id text, p_price int) returns void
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
  if p_price is null or p_price not between 0 and 100000 then
    raise exception 'invalid_input: price' using errcode = '22023';
  end if;

  if p_kind = 'size' then
    -- compared as text, so a non-numeric id is a plain miss rather than a cast error
    select price into v_before from public.product_sizes where id::text = p_id for update;
    update public.product_sizes set price = p_price where id::text = p_id;
  elsif p_kind = 'modifier' then
    select price into v_before from public.modifiers where id = p_id for update;
    update public.modifiers set price = p_price where id = p_id;
  else
    raise exception 'invalid_input: kind' using errcode = '22023';
  end if;
  if not found then
    raise exception 'invalid_input: id' using errcode = '22023';
  end if;

  insert into public.admin_events (actor, kind, ref, before, after)
  values (auth.uid(), 'price', p_kind || ':' || p_id, to_jsonb(v_before), to_jsonb(p_price));
end;
$$;

create function public.set_paused(p_paused boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() not in ('barista', 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_paused is null then
    raise exception 'invalid_input: paused' using errcode = '22023';
  end if;

  update public.settings set value = to_jsonb(p_paused) where key = 'kiosk_paused';
  insert into public.admin_events (actor, kind, ref, after)
  values (auth.uid(), 'pause', 'kiosk_paused', to_jsonb(p_paused));
end;
$$;

-- Devices, time, kiosk log -------------------------------------------------------------------------

create function public.heartbeat(p_device text, p_version text) returns void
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

  insert into public.devices (id, kind, last_seen, app_version)
  values (p_device, public.app_role(), now(), p_version)
  on conflict (id) do update
    set kind = excluded.kind, last_seen = excluded.last_seen, app_version = excluded.app_version;
end;
$$;

-- Screens count timers from server time (offset to their own clock), not from the device clock.
create function public.server_now() returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() not in ('kiosk', 'barista', 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return now();
end;
$$;

-- p_order may name an order that never reached the server (send_failed), so it is not checked.
create function public.log_kiosk_event(p_kind text, p_order uuid, p_detail jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('send_failed', 'offline_screen', 'price_changed', 'unavailable') then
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

-- Privileges -------------------------------------------------------------------------------------

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function
  public.set_status(uuid, text, text, boolean),
  public.mark_seen(uuid[]),
  public.set_available(text, text, boolean),
  public.set_price(text, text, int),
  public.set_paused(boolean),
  public.heartbeat(text, text),
  public.server_now(),
  public.log_kiosk_event(text, uuid, jsonb)
  from public, anon;
grant execute on function
  public.set_status(uuid, text, text, boolean),
  public.mark_seen(uuid[]),
  public.set_available(text, text, boolean),
  public.set_price(text, text, int),
  public.set_paused(boolean),
  public.heartbeat(text, text),
  public.server_now(),
  public.log_kiosk_event(text, uuid, jsonb)
  to authenticated;

-- expire_unpaid: pg_cron runs it as the owner; only the service role may call it otherwise.
revoke execute on function public.expire_unpaid() from public, anon, authenticated;
grant execute on function public.expire_unpaid() to service_role;
