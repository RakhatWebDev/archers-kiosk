-- What Supabase provides and the migrations use, for a throwaway plain PostgreSQL 16 (run as a superuser, before
-- the migrations): the API roles with Supabase's default privileges, auth.jwt()/auth.uid() from the
-- request.jwt.claims setting (as PostgREST sets it), the storage tables the menu-photos bucket needs, the realtime
-- publication, pgcrypto in schema extensions, and stand-ins for pg_cron (cron.job), pg_net (a request queue and
-- _http_response that a test fills in place of the network; http_post and http_get) and Vault (vault.decrypted_secrets).
--
-- Never run this against a real project: it is for a local or CI database only.
--
-- A test acts as a role with:
--   set local role authenticated;
--   set local request.jwt.claims = '{"sub": "<uuid>", "app_metadata": {"role": "kiosk"}}';

-- Roles -----------------------------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end;
$$;

-- So that `set role` works for the superuser running the tests (a no-op for a superuser, needed otherwise).
grant anon, authenticated, service_role to current_user;

grant usage on schema public to anon, authenticated, service_role;
-- Supabase's defaults: everything created in public is open to the API roles until a migration revokes it.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- auth ------------------------------------------------------------------------------------------------

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create or replace function auth.jwt() returns jsonb
language sql
stable
as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

create or replace function auth.uid() returns uuid
language sql
stable
as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;

grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;

-- extensions: pgcrypto (crypt, gen_salt) -------------------------------------------------------------

create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role;
create extension if not exists pgcrypto with schema extensions;

-- storage ---------------------------------------------------------------------------------------------

create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;
create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[]
);
create table if not exists storage.objects (
  id        uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name      text,
  owner     uuid
);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;

-- realtime --------------------------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end;
$$;

-- pg_cron and pg_net: registered as installed, so the migrations' `create extension if not exists` skip them -----

insert into pg_catalog.pg_extension (oid, extname, extowner, extnamespace, extrelocatable, extversion)
select (select max(oid::int) + n from pg_catalog.pg_extension)::oid, name, (select oid from pg_roles where rolname = current_user),
       'pg_catalog'::regnamespace, false, 'stub'
  from (values (1, 'pg_cron'), (2, 'pg_net')) as x(n, name)
 where not exists (select 1 from pg_catalog.pg_extension e where e.extname = x.name);

create schema if not exists cron;
create table if not exists cron.job (
  jobid    bigserial primary key,
  schedule text not null,
  command  text not null,
  jobname  text unique
);

-- pg_cron's: a job of the same name is replaced.
create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint
language sql
as $$
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning jobid
$$;

create or replace function cron.unschedule(job_id bigint) returns boolean
language plpgsql
as $$
begin
  delete from cron.job where jobid = job_id;
  if not found then
    raise exception 'could not find valid entry for job %', job_id;
  end if;
  return true;
end;
$$;

create or replace function cron.unschedule(job_name text) returns boolean
language sql
as $$ select cron.unschedule((select jobid from cron.job where jobname = job_name)) $$;

create schema if not exists net;

-- pg_net: http_post queues a request; its worker later deletes it from the queue and stores the answer in
-- _http_response under the same id. A test plays the worker.
create table if not exists net.http_request_queue (
  id                   bigserial primary key,
  method               text not null,
  url                  text not null,
  headers              jsonb,
  body                 jsonb,
  timeout_milliseconds int not null
);
create table if not exists net._http_response (
  id           bigint primary key,
  status_code  int,
  content_type text,
  headers      jsonb,
  content      text,
  timed_out    boolean,
  error_msg    text,
  created      timestamptz not null default now()
);

create or replace function net.http_post(
  url text,
  body jsonb default '{}',
  params jsonb default '{}',
  headers jsonb default '{"Content-Type": "application/json"}',
  timeout_milliseconds int default 5000
) returns bigint
language sql
as $$
  insert into net.http_request_queue (method, url, headers, body, timeout_milliseconds)
  values ('POST', url, headers, body, timeout_milliseconds)
  returning id
$$;

-- pg_net's GET (the healthcheck ping): queued the same way, no body.
create or replace function net.http_get(
  url text,
  params jsonb default '{}',
  headers jsonb default '{}',
  timeout_milliseconds int default 5000
) returns bigint
language sql
as $$
  insert into net.http_request_queue (method, url, headers, body, timeout_milliseconds)
  values ('GET', url, headers, null, timeout_milliseconds)
  returning id
$$;

-- Vault -------------------------------------------------------------------------------------------------

create schema if not exists vault;
create table if not exists vault.decrypted_secrets (
  id               uuid primary key default gen_random_uuid(),
  name             text unique,
  decrypted_secret text
);
