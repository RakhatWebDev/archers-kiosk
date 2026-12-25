-- What the pilot is asked after a week, whether there is a queue at the one iPad, and an order the owner cancelled.
--
-- 1. Two more kinds of kiosk events, for «Отчёт»:
--      accepted {"shown_s": 42}                                       the barista accepted the order: how long its ticket had
--                                                                     stood on the screen (not_accepted says the same of the lost)
--      left     {"cups": 2, "total": 2780}                            a guest had chosen drinks and walked away before the ticket
-- 2. cancelled_orders(): the kiosk may not read orders back, so an order the owner cancelled in «Заказы» stayed in the sums of
--    the barista's window. It gets the ids of today's and yesterday's orders that were ever cancelled and whether they are
--    now (the owner may put one back), and nothing else.
--
-- Backward compatibility: an older kiosk sends neither kind and does not ask. A new kiosk on a database without this
-- migration: the events are refused (22023) and leave its outbox, the ids do not come, its window counts as before.

alter table public.kiosk_events drop constraint kiosk_events_kind_check,
  add constraint kiosk_events_kind_check check (kind in ('send_failed', 'offline_screen', 'price_changed',
                                                         'unavailable', 'not_accepted', 'client_error', 'accepted', 'left'));

-- The body of 20261209000000_menu_editor.sql with the two kinds. CREATE OR REPLACE keeps its privileges.
create or replace function public.log_kiosk_event(p_kind text, p_order uuid, p_detail jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('send_failed', 'offline_screen', 'price_changed', 'unavailable', 'not_accepted',
                                      'client_error', 'accepted', 'left') then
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

create function public.cancelled_orders() returns table (id uuid, cancelled boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.app_role() <> 'kiosk' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- a business day (05:00 in Almaty) is a day of UTC
  return query select o.id, o.status = 'cancelled' from public.orders o
                where o.biz_day >= (now() at time zone 'UTC')::date - 1
                  and (o.status = 'cancelled'
                       or exists (select 1 from public.order_events e where e.order_id = o.id and e.to_status = 'cancelled'));
end;
$$;

-- Supabase's default privileges grant EXECUTE to anon too, so revoking from public alone is not enough.
revoke execute on function public.cancelled_orders() from public, anon;
grant execute on function public.cancelled_orders() to authenticated;
