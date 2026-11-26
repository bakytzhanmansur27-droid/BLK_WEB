/**
 * Postgres в памяти «как Supabase» (PGlite): схема auth (users, uid(),
 * mfa_factors), роли anon / authenticated с правами по умолчанию, минимальные
 * Storage и Realtime — и все миграции supabase/migrations по порядку.
 * Общая для db:verify-seed и проверки сида нагрузки (scripts/load).
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SUPABASE_DIR = join(__dirname, "..", "..", "supabase");

/** skip — миграции, которые не применять (замер «до» в scripts/load/bench-rls.ts). */
export async function supabaseLikePglite(
  opts: { skip?: string[] } = {},
): Promise<PGlite> {
  const pg = new PGlite();
  // Окружение Supabase: схема auth, auth.uid(), роли
  await pg.exec(`
  create schema auth;
  create table auth.users (
    id uuid primary key, email text, raw_user_meta_data jsonb default '{}',
    email_confirmed_at timestamptz, last_sign_in_at timestamptz
  );
  -- Как в Supabase: sub — из request.jwt.claim.sub, иначе из request.jwt.claims
  create function auth.uid() returns uuid language sql stable
    as $$ select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
    )::uuid $$;
  -- Supabase MFA: подтверждённые факторы (2FA, миграция 20261031120000_mfa_auth)
  create table auth.mfa_factors (
    id uuid primary key default gen_random_uuid(), user_id uuid not null,
    factor_type text not null default 'totp', status text not null default 'verified',
    created_at timestamptz not null default now(), updated_at timestamptz not null default now()
  );
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  -- Как в Supabase: права выдаются при создании объекта, а revoke в
  -- миграциях их отнимает (grant после миграций затёр бы revoke)
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;

  -- Storage и Realtime (как в Supabase, в минимальном объёме)
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id), name text not null,
    owner uuid, created_at timestamptz default now(),
    -- size и mimetype — как пишет Storage после загрузки (лимиты вложений Blink)
    metadata jsonb
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[]
    language sql immutable
    as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
  grant execute on function storage.foldername(text) to authenticated;
  create publication supabase_realtime;
`);
  for (const file of readdirSync(join(SUPABASE_DIR, "migrations")).sort()) {
    if (opts.skip?.includes(file)) continue;
    await pg.exec(readFileSync(join(SUPABASE_DIR, "migrations", file), "utf8"));
  }
  return pg;
}
