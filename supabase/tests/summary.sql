-- day_summary (20261225120000_day_summary.sql), whole texts:
--   1. an empty day; a quiet day has no trouble block and no line with 0
--   2. a busy day: average check, the same weekday a week before, the top three (cups, then the alphabet), discounts
--      with their cups, cancelled, what ran out today, and every trouble line
--   3. the comparison down, level and absent; every weekday's words
--   4. a hostile event detail does not break the summary

begin;
\ir _helpers.psql

-- One accepted order written straight to the tables: p_items = [[product, qty, unit_price, base_price, pct], …]
create function pg_temp.sold(p_day date, p_number int, p_items jsonb, p_status text default 'done', p_mismatch boolean default false)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.orders (id, biz_day, number, status, here, total, price_mismatch)
  select v_id, p_day, p_number, p_status, true, sum((e ->> 1)::int * (e ->> 2)::int), p_mismatch from jsonb_array_elements(p_items) as t(e);
  insert into public.order_items (order_id, product_id, size_id, qty, unit_price, title, base_price, discount_pct)
  select v_id, e ->> 0, 1, (e ->> 1)::int, (e ->> 2)::int, (select ticket_name from public.products where id = e ->> 0),
         (e ->> 3)::int, (e ->> 4)::int
    from jsonb_array_elements(p_items) as t(e);
  return v_id;
end;
$$;
create function pg_temp.happened(p_day date, p_kind text, p_order uuid, p_detail jsonb default '{}') returns void
language sql
as $$ insert into public.kiosk_events (at, kind, order_id, detail) values (p_day::timestamp at time zone 'UTC' + interval '6 hours', p_kind, p_order, p_detail) $$;

-- 1. Empty and quiet ------------------------------------------------------------------------------------

select pg_temp.eq(public.day_summary('2030-01-10'), E'📊 Итоги дня 10.01, четверг\nЗаказов не было', 'empty day');
select pg_temp.sold('2030-01-10', 1, '[["latte", 1, 1290, 1290, 0], ["raf", 1, 1390, 1390, 0]]');
select pg_temp.eq(public.day_summary('2030-01-10'),
                  E'📊 Итоги дня 10.01, четверг\nЗаказов: 1 на 2 680 ₸\nСредний чек: 2 680 ₸\nТоп: Латте 1, Раф 1', 'quiet day');

-- 2. A busy day -------------------------------------------------------------------------------------------

do $$
declare
  v_day date := '2030-01-17';
  v_id  uuid;
begin
  perform pg_temp.sold(v_day, 1, '[["latte", 3, 1290, 1290, 0]]');
  -- 20% off 1 390, rounded down to 10 ₸: 1 110, so 280 a cup
  perform pg_temp.sold(v_day, 2, '[["raf", 2, 1110, 1390, 20], ["cappuccino", 2, 1290, 1290, 0]]', 'done', true);
  perform pg_temp.sold(v_day, 3, '[["americano", 1, 1190, 1190, 0]]');
  perform pg_temp.sold(v_day, 4, '[["americano", 9, 1190, 1190, 0]]', 'cancelled', true);

  -- two events of one order count once, the larger total; one accepted later does not count; one with no order does
  v_id := gen_random_uuid();
  perform pg_temp.happened(v_day, 'not_accepted', v_id, '{"total": 1390}');
  perform pg_temp.happened(v_day, 'not_accepted', v_id, '{"total": 1390, "reason": "reload"}');
  perform pg_temp.happened(v_day, 'not_accepted', (select id from public.orders where biz_day = v_day and number = 1), '{"total": 3870}');
  perform pg_temp.happened(v_day, 'not_accepted', null, '{"total": 1000}');
  perform pg_temp.happened(v_day, 'send_failed', gen_random_uuid());
  perform pg_temp.happened(v_day, 'client_error', null);

  -- off and still off: the drink by the admin, the milk by PIN; back again, and off since another day: not said
  update public.products set available = false where id in ('red-arrow', 'raf');
  update public.modifiers set available = false where id = 'm-oat';
  insert into public.admin_events (at, kind, ref, after)
  select d::timestamp at time zone 'UTC' + interval '7 hours', 'available', ref, after from (values
    (v_day, 'product:red-arrow', 'false'::jsonb), (v_day, 'modifier:m-oat', '{"available": false, "via": "pin"}'),
    (v_day, 'product:latte', 'false'), (v_day, 'product:latte', 'true'), (v_day - 1, 'product:raf', 'false')) as x(d, ref, after);

  perform pg_temp.eq(public.day_summary(v_day), array_to_string(array[
    '📊 Итоги дня 17.01, четверг',
    'Заказов: 3 на 9 860 ₸',
    'Средний чек: 3 287 ₸',
    '+268% к прошлому четвергу (2 680 ₸)',
    'Топ: Латте 3, Капучино 2, Раф 2',
    'Скидки: −560 ₸, чашек: 2',
    'Отменено: 1',
    'Закончилось сегодня: Красная стрела, Овсяное (молоко)',
    '',
    '⚠️ На что обратить внимание',
    'Не приняты на экране: 2 на 2 390 ₸',
    'Не сохранены сервером: 1',
    'Расхождения цены: 1',
    'Ошибки киоска: 1'], E'\n'), 'busy day');
end;
$$;

-- 3. The comparison ---------------------------------------------------------------------------------------

do $$
declare
  v_words text[] := array['прошлому понедельнику', 'прошлому вторнику', 'прошлой среде', 'прошлому четвергу', 'прошлой пятнице',
                          'прошлой субботе', 'прошлому воскресенью'];
  v_day   date;
begin
  for n in 0..6 loop   -- 2030-02-04 is a Monday
    v_day := date '2030-02-04' + n;
    perform pg_temp.sold(v_day, 1, '[["latte", 2, 1000, 1000, 0]]');
    perform pg_temp.sold(v_day + 7, 1, '[["latte", 1, 1000, 1000, 0]]');
    perform pg_temp.sold(v_day + 14, 1, '[["latte", 1, 1000, 1000, 0]]');
    perform pg_temp.eq(public.day_summary(v_day) like '%\%%', false, 'nothing a week before: no line');
    perform pg_temp.eq(split_part(public.day_summary(v_day + 7), E'\n', 4), '−50% к ' || v_words[n + 1] || ' (2 000 ₸)', 'down');
    perform pg_temp.eq(split_part(public.day_summary(v_day + 14), E'\n', 4), '0% к ' || v_words[n + 1] || ' (1 000 ₸)', 'level');
  end loop;
end;
$$;

-- 4. Hostile details --------------------------------------------------------------------------------------

select pg_temp.happened('2030-03-01', 'not_accepted', gen_random_uuid(), d::jsonb)
  from unnest(array['{"total": 1e30}', '{"total": -5}', '{"total": "x"}', '[]', '"x"', 'null']) as d;
select pg_temp.eq(public.day_summary('2030-03-01'),
                  E'📊 Итоги дня 01.03, пятница\nЗаказов не было\n\n⚠️ На что обратить внимание\nНе приняты на экране: 6 на 1 000 000 ₸', 'hostile details');

\echo summary.sql: all checks passed
rollback;
