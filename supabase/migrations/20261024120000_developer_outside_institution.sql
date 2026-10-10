-- =============================================================================
-- Разработчик вне учреждения — доводка (после 20261023120100_developer_role_apply).
--
-- На живой базе аккаунт разработчика мог быть привязан к записи
-- преподавателя/студента (link_person по совпавшему email) — тогда
-- notifications_fanout рассылал ему объявления «всем», а notify() — уведомления
-- по этой записи. Теперь:
-- 1. Профиль разработчика отвязывается от teachers / students.
-- 2. link_person() разработчика не привязывает и роль ему не меняет
--    (иначе подтверждение email упало бы на check profiles_developer_role).
-- 3. notifications_fanout и notify() разработчикам ничего не пишут.
-- =============================================================================

-- 1. Отвязать
update public.teachers t set profile_id = null
  from public.profiles p
 where p.id = t.profile_id and p.role = 'developer';
update public.students s set profile_id = null
  from public.profiles p
 where p.id = s.profile_id and p.role = 'developer';

-- 2. Привязка по email — не для разработчика
create or replace function public.link_person(p_user_id uuid, p_email text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_teacher public.teachers;
  v_student public.students;
begin
  if p_email is null then
    return;
  end if;
  -- Разработчик платформы — вне учреждения
  if exists (select 1 from public.profiles where id = p_user_id and role = 'developer') then
    return;
  end if;

  select * into v_teacher from public.teachers
  where lower(email) = lower(p_email) and profile_id is null
  limit 1;
  if v_teacher.id is null then
    select * into v_student from public.students
    where lower(email) = lower(p_email) and profile_id is null
    limit 1;
  end if;
  if v_teacher.id is null and v_student.id is null then
    return;
  end if;

  if v_teacher.id is not null then
    update public.teachers set profile_id = p_user_id where id = v_teacher.id;
  else
    update public.students set profile_id = p_user_id where id = v_student.id;
  end if;

  -- Админа не понижаем
  update public.profiles
     set role = case
                  when role = 'admin' then role
                  when v_teacher.id is not null then 'teacher'::public.user_role
                  else 'student'::public.user_role
                end,
         full_name = case
                       when full_name = '' then coalesce(v_teacher.full_name, v_student.full_name)
                       else full_name
                     end
   where id = p_user_id;
end;
$$;

revoke execute on function public.link_person(uuid, text) from public, anon, authenticated;

-- 3. Объявления — только студентам и преподавателям учреждения
create or replace function public.notifications_fanout()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.inbox (profile_id, kind, title, body, target, ref, notification_id)
  select p.profile_id, 'announcement', left(new.title, 160), left(new.message, 600),
         'announcement', jsonb_build_object('level', new.type), new.id
    from (
      select s.profile_id from public.students s
       where s.status = 'active' and s.archived_at is null
         and (new.audience::text in ('all_students', 'everyone')
              or (new.audience::text = 'group' and s.group_id = new.group_id))
      union
      select t.profile_id from public.teachers t
       where t.status = 'active' and t.archived_at is null
         and new.audience::text in ('teachers', 'everyone')
    ) p
    join public.profiles pr on pr.id = p.profile_id and pr.role <> 'developer'
   where p.profile_id is distinct from new.author_id;
  return null;
end;
$$;

-- Уведомления — не разработчику (тело — как в 20261020120000_notifications)
create or replace function public.notify(
  p_profile uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_target text,
  p_ref jsonb default '{}',
  p_key text default null,
  p_mode text default 'once' -- once | merge
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_setting text := public.notify_setting(p_kind);
  v_title text := left(btrim(p_title), 160);
  v_body text := left(btrim(coalesce(p_body, '')), 600);
begin
  if p_profile is null then
    return; -- у человека нет аккаунта
  end if;
  if exists (select 1 from public.profiles where id = p_profile and role = 'developer') then
    return; -- разработчик платформы — вне учреждения
  end if;
  if v_setting is not null and exists (
    select 1 from public.profiles
     where id = p_profile
       and (settings -> 'notify' ->> v_setting) = 'false'
  ) then
    return; -- тип выключен в настройках
  end if;

  if p_key is not null and p_mode = 'merge' then
    update public.inbox
       set title = v_title, body = v_body, ref = p_ref, created_at = now()
     where profile_id = p_profile and key = p_key and read_at is null;
    if found then
      return;
    end if;
  elsif p_key is not null then
    if exists (select 1 from public.inbox where profile_id = p_profile and key = p_key) then
      return;
    end if;
  end if;

  insert into public.inbox (profile_id, kind, title, body, target, ref, key)
  values (p_profile, p_kind, v_title, v_body, p_target, p_ref, p_key)
  on conflict (profile_id, key) where read_at is null and key is not null do nothing;
end;
$$;
