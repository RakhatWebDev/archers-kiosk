-- «Заставка» (20261225130000_splash.sql) on a throwaway database, one transaction rolled back: set_splash validates, saves
-- and journals; null goes back to the build's own order; the admin only; the kiosk reads it.

begin;
\ir _helpers.psql

create function pg_temp.splash() returns jsonb
language sql
stable
security definer
as $$ select value from public.settings where key = 'splash' $$;

create function pg_temp.journal() returns jsonb
language sql
stable
security definer
as $$ select coalesce(jsonb_agg(jsonb_build_object('actor', actor, 'ref', ref, 'before', before, 'after', after) order by id), '[]')
        from public.admin_events where kind = 'splash' $$;

select pg_temp.act('admin');
do $$
declare
  one jsonb := '{"drinks": ["latte", "raf"], "films": ["s-lukom", "puta"], "off": ["puta"], "every": 3}';
  two jsonb := '{"drinks": [], "films": [], "off": [], "every": 10}';
begin
  perform pg_temp.eq(pg_temp.splash(), 'null'::jsonb, 'as the build has it at first');
  perform public.set_splash(p_splash := one || '{"extra": 1}');
  perform pg_temp.eq(pg_temp.splash(), one, 'saved, without what is not its own');
  perform public.set_splash(p_splash := one);
  perform public.set_splash(p_splash := two);
  perform public.set_splash(p_splash := null);
  perform pg_temp.eq(pg_temp.splash(), 'null'::jsonb, 'back to the build''s order');
  perform pg_temp.eq(pg_temp.journal(), jsonb_build_array(
    jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'splash', 'before', null, 'after', one),
    jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'splash', 'before', one, 'after', two),
    jsonb_build_object('actor', pg_temp.uid('admin'), 'ref', 'splash', 'before', two, 'after', null)), 'the journal: a repeat adds nothing');

  perform pg_temp.refused($q$ select public.set_splash('[]') $q$, '22023', 'invalid_input: splash', 'not an object');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"drinks": ["no-such"]}'), '22023', 'invalid_input: drinks', 'unknown drink');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"drinks": ["raf", "raf"]}'), '22023', 'invalid_input: drinks', 'a drink twice');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"drinks": "raf"}'), '22023', 'invalid_input: drinks', 'not a list');
  perform pg_temp.refused(format('select public.set_splash(%L)', one - 'drinks'), '22023', 'invalid_input: drinks', 'no drinks key');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"films": ["../x"]}'), '22023', 'invalid_input: films', 'not an id');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"off": ["qalqan"]}'), '22023', 'invalid_input: films', 'off is not among the films');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"films": [1]}'), '22023', 'invalid_input: films', 'not a text');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"every": 0}'), '22023', 'invalid_input: every', 'every 0');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"every": 2.5}'), '22023', 'invalid_input: every', 'every 2.5');
  perform pg_temp.refused(format('select public.set_splash(%L)', one || '{"every": "3"}'), '22023', 'invalid_input: every', 'every as a text');
  perform pg_temp.eq(jsonb_array_length(pg_temp.journal()), 3, 'a refusal changes nothing');
end;
$$;

select pg_temp.act('testkiosk');
do $$
begin
  perform pg_temp.eq((select count(*)::int from public.settings where key = 'splash'), 1, 'the kiosk reads it');
  perform pg_temp.refused($q$ select public.set_splash(null) $q$, '42501', 'forbidden', 'the kiosk does not write it');
end;
$$;
select pg_temp.act('barista');
do $$ begin perform pg_temp.refused($q$ select public.set_splash(null) $q$, '42501', 'forbidden', 'nor the barista'); end; $$;
select pg_temp.act('anon');
do $$ begin perform pg_temp.refused($q$ select public.set_splash(null) $q$, '42501', null, 'nor anyone'); end; $$;

\echo 'splash.sql: all checks passed'
rollback;
