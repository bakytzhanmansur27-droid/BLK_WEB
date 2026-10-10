-- =============================================================================
-- Личные данные — только админу (аудит RLS, п. 5 и 13).
--
-- students.iin читали преподаватели (политика "teacher: students of own
-- groups" отдаёт строку целиком), teachers.phone — все вошедшие ("all: read").
-- Колоночные права тут не помогают: админ, преподаватель и студент — одна роль
-- authenticated. Поэтому данные вынесены в отдельные таблицы:
--   student_private (student_id, iin)   — ИИН;
--   teacher_private (teacher_id, phone) — телефон преподавателя.
-- Доступ — одна политика "admin: all"; grant authenticated нужен самому админу,
-- остальным строки закрывает RLS. Email по-прежнему виден всем вошедшим.
-- Старые строки audit_log с ИИН/телефоном читает только админ ("admin: read
-- audit"), они не меняются.
-- =============================================================================

create table public.student_private (
  student_id text primary key references public.students (id) on delete cascade,
  iin text not null unique check (iin ~ '^\d{12}$'),
  updated_at timestamptz not null default now()
);

create table public.teacher_private (
  teacher_id text primary key references public.teachers (id) on delete cascade,
  phone text not null check (btrim(phone) <> ''),
  updated_at timestamptz not null default now()
);

insert into public.student_private (student_id, iin)
select id, iin from public.students where iin is not null;

insert into public.teacher_private (teacher_id, phone)
select id, btrim(phone) from public.teachers where nullif(btrim(phone), '') is not null;

alter table public.students drop column iin;
alter table public.teachers drop column phone;

-- ---------- Права
alter table public.student_private enable row level security;
alter table public.teacher_private enable row level security;

revoke all on public.student_private from public, anon, authenticated;
revoke all on public.teacher_private from public, anon, authenticated;
grant select, insert, update, delete on public.student_private to authenticated;
grant select, insert, update, delete on public.teacher_private to authenticated;

create policy "admin: all" on public.student_private for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin: all" on public.teacher_private for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ---------- updated_at и журнал
create trigger set_updated_at before update on public.student_private
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.teacher_private
  for each row execute function public.set_updated_at();

-- record_id: у новых таблиц ключ — student_id / teacher_id, а не id
-- (у остальных — как раньше)
create or replace function public.write_audit_log()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if current_setting('blk.recalc', true) = 'on' and pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id, old_data, new_data)
  values (
    auth.uid(),
    tg_op,
    tg_table_name,
    case tg_table_name
      when 'student_private' then coalesce(v_new ->> 'student_id', v_old ->> 'student_id')
      when 'teacher_private' then coalesce(v_new ->> 'teacher_id', v_old ->> 'teacher_id')
      else coalesce(v_new ->> 'id', v_old ->> 'id')
    end,
    v_old,
    v_new
  );
  return coalesce(new, old);
end;
$$;

create trigger audit after insert or update or delete on public.student_private
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.teacher_private
  for each row execute function public.write_audit_log();
