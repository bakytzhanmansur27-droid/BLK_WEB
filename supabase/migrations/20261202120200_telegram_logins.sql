-- =============================================================================
-- «Telegram-дежурный»: сколько людей уже входили — по группам (студенты) и
-- по учреждениям (преподаватели). Дайджест первых входов сравнивает это с
-- тем, о чём уже сообщал (telegram_alert_state 'firstlogin'). Вошёл —
-- auth.users.last_sign_in_at не пуст: и вход по паролю, и ссылка из
-- приглашения. Только числа и названия; клиенту закрыто.
-- =============================================================================

create or replace function public.telegram_login_progress()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(x.r order by x.r ->> 'institution', x.r ->> 'kind', x.r ->> 'group'), '[]'::jsonb)
  from (
    select jsonb_build_object(
             'institution_id', i.id, 'institution', i.name, 'kind', 'student',
             'group', s.group_id, 'total', count(*), 'signed_in', count(u.last_sign_in_at)) as r
      from public.students s
      join public.institutions i on i.id = s.institution_id
      left join auth.users u on u.id = s.profile_id
     where s.archived_at is null
     group by i.id, i.name, s.group_id
    union all
    select jsonb_build_object(
             'institution_id', i.id, 'institution', i.name, 'kind', 'teacher',
             'group', '', 'total', count(*), 'signed_in', count(u.last_sign_in_at))
      from public.teachers t
      join public.institutions i on i.id = t.institution_id
      left join auth.users u on u.id = t.profile_id
     where t.archived_at is null
     group by i.id, i.name
  ) x
$$;

revoke execute on function public.telegram_login_progress() from public, anon, authenticated;
