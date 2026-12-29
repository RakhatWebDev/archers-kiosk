-- «Тема киоска» (20261229000000_themes.sql) on a throwaway database, one transaction rolled back: set_theme validates, saves and
-- journals one theme at a time; null gives it back to the build; the kiosk reads the row, only the admin writes it.

begin;
\ir _helpers.psql

create function pg_temp.themes() returns jsonb
language sql
as $$ select value from public.settings where key = 'themes' $$;

select pg_temp.act('admin');
do $$
declare
  ny jsonb := '{"on": true, "from": "12-15", "to": "01-14"}';
  spring jsonb := '{"on": false, "from": "03-14", "to": "03-25"}';
  bad jsonb;
begin
  perform pg_temp.eq(pg_temp.themes(), 'null'::jsonb, 'as the build has it at first');
  perform public.set_theme(p_theme := 'newyear', p_rule := ny || '{"extra": 1}');
  perform pg_temp.eq(pg_temp.themes(), jsonb_build_object('newyear', ny), 'saved, without what is not its own');
  perform public.set_theme(p_theme := 'newyear', p_rule := ny);
  perform public.set_theme(p_theme := 'nauryz', p_rule := spring);
  perform pg_temp.eq(pg_temp.themes(), jsonb_build_object('newyear', ny, 'nauryz', spring), 'the other one stays');
  perform public.set_theme(p_theme := 'newyear', p_rule := null);
  perform public.set_theme(p_theme := 'nauryz', p_rule := null);
  perform public.set_theme(p_theme := 'nauryz', p_rule := null);
  perform pg_temp.eq(pg_temp.themes(), 'null'::jsonb, 'back to the build');
  perform pg_temp.eq((select jsonb_agg(jsonb_build_object('ref', ref, 'before', before, 'after', after) order by id) from public.admin_events where kind = 'theme'),
    jsonb_build_array(
      jsonb_build_object('ref', 'theme:newyear', 'before', null, 'after', ny),
      jsonb_build_object('ref', 'theme:nauryz', 'before', null, 'after', spring),
      jsonb_build_object('ref', 'theme:newyear', 'before', ny, 'after', null),
      jsonb_build_object('ref', 'theme:nauryz', 'before', spring, 'after', null)), 'the journal: a repeat adds nothing');

  perform public.set_theme(p_theme := 'newyear', p_rule := ny || '{"to": "02-29"}');
  for bad in select * from jsonb_array_elements('["2-1", "02-30", "04-31", "13-01", "00-10", "01-00", 115, null, "01-14 "]') loop
    perform pg_temp.refused(format('select public.set_theme(%L, %L)', 'newyear', ny || jsonb_build_object('to', bad)), '22023', 'invalid_input: days', bad::text);
  end loop;
  perform pg_temp.refused(format('select public.set_theme(%L, %L)', 'newyear', ny - 'from'), '22023', 'invalid_input: days', 'no from');
  perform pg_temp.refused(format('select public.set_theme(%L, %L)', 'newyear', ny || '{"on": 1}'), '22023', 'invalid_input: rule', 'on is a number');
  perform pg_temp.refused($q$ select public.set_theme('newyear', '[]') $q$, '22023', 'invalid_input: rule', 'not an object');
  perform pg_temp.refused($q$ select public.set_theme('New Year', null) $q$, '22023', 'invalid_input: theme', 'not an id');
  perform pg_temp.refused($q$ select public.set_theme(null, null) $q$, '22023', 'invalid_input: theme', 'no id');
end;
$$;

select pg_temp.act('testkiosk');
do $$
begin
  perform pg_temp.eq((select count(*)::int from public.settings where key = 'themes'), 1, 'the kiosk reads it');
  perform pg_temp.refused($q$ select public.set_theme('newyear', null) $q$, '42501', 'forbidden', 'the kiosk does not write it');
end;
$$;
select pg_temp.act('barista');
do $$ begin perform pg_temp.refused($q$ select public.set_theme('newyear', null) $q$, '42501', 'forbidden', 'nor the barista'); end; $$;
select pg_temp.act('anon');
do $$ begin perform pg_temp.refused($q$ select public.set_theme('newyear', null) $q$, '42501', null, 'nor anyone'); end; $$;

\echo 'themes.sql: all checks passed'
rollback;
