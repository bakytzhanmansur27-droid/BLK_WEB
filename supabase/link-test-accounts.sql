-- =============================================================================
-- Тестовые аккаунты: роли и привязка к записям преподавателя/студента.
--
-- Сначала создайте пользователей в Dashboard → Authentication → Add user
-- (с «Auto Confirm User»):
--   admin@blk.edu          — администратор
--   b.sarsenbaev@blk.edu   — преподаватель T-001 (Сарсенбаев Б. К.)
--   d.seitkazy@blk.edu     — студент ST-24002 (Данияр Сейтказы)
-- Затем выполните этот файл целиком в SQL Editor. Повторный запуск безопасен.
-- Кого нет в auth.users — пропускается с NOTICE.
-- Записи и аккаунты — учреждения №1 (миграция 20261025120000_institutions).
-- =============================================================================

do $$
declare
  v_accounts constant jsonb := '[
    {"email": "admin@blk.edu",        "role": "admin"},
    {"email": "b.sarsenbaev@blk.edu", "role": "teacher", "teacher_id": "T-001"},
    {"email": "d.seitkazy@blk.edu",   "role": "student", "student_id": "ST-24002"}
  ]';
  v_account jsonb;
  v_user_id uuid;
  v_name text;
  v_inst constant uuid := '00000000-0000-4000-8000-000000000001';
begin
  for v_account in select * from jsonb_array_elements(v_accounts) loop
    select id into v_user_id from auth.users
    where lower(email) = v_account ->> 'email';
    if v_user_id is null then
      raise notice 'Нет пользователя % — создайте его в Authentication', v_account ->> 'email';
      continue;
    end if;

    -- Без подтверждённого email вход не пройдёт
    update auth.users set email_confirmed_at = now()
    where id = v_user_id and email_confirmed_at is null;

    -- Профиль создаёт триггер при регистрации; на всякий случай — здесь
    insert into public.profiles (id, email, institution_id)
    values (v_user_id, v_account ->> 'email', v_inst)
    on conflict (id) do nothing;

    -- Аккаунт привязан ровно к одной записи
    update public.teachers set profile_id = null
    where profile_id = v_user_id
      and (institution_id <> v_inst or id is distinct from v_account ->> 'teacher_id');
    update public.students set profile_id = null
    where profile_id = v_user_id
      and (institution_id <> v_inst or id is distinct from v_account ->> 'student_id');

    v_name := null;
    if v_account ? 'teacher_id' then
      update public.teachers set profile_id = v_user_id
      where institution_id = v_inst and id = v_account ->> 'teacher_id'
      returning full_name into v_name;
      if v_name is null then
        raise exception 'Нет преподавателя % — сначала примените seed', v_account ->> 'teacher_id';
      end if;
    elsif v_account ? 'student_id' then
      update public.students set profile_id = v_user_id
      where institution_id = v_inst and id = v_account ->> 'student_id'
      returning full_name into v_name;
      if v_name is null then
        raise exception 'Нет студента % — сначала примените seed', v_account ->> 'student_id';
      end if;
    end if;

    -- В SQL Editor auth.uid() пустой — protect_profile_role роль менять разрешает
    update public.profiles
       set role = (v_account ->> 'role')::public.user_role,
           institution_id = v_inst,
           full_name = coalesce(v_name, nullif(full_name, ''), 'Администратор')
     where id = v_user_id;
  end loop;
end $$;

-- Итог: у каждого аккаунта роль и запись («—» у админа — так и должно быть)
select u.email,
       p.role,
       p.full_name,
       coalesce(t.id, s.id, '—') as linked_to,
       u.email_confirmed_at is not null as confirmed
from auth.users u
join public.profiles p on p.id = u.id
left join public.teachers t on t.profile_id = u.id
left join public.students s on s.profile_id = u.id
where lower(u.email) in ('admin@blk.edu', 'b.sarsenbaev@blk.edu', 'd.seitkazy@blk.edu')
order by p.role;
