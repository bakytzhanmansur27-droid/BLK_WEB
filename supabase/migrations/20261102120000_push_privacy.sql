-- =============================================================================
-- Push на экране блокировки: оценки — без баллов.
--
-- profiles.settings.pushHideContent (по умолчанию — да, не false): push об
-- оценке, балле за занятие и проверенной работе приходит как «Новая оценка
-- по <дисциплина>» без текста (lockScreenText в lib/push/shared.ts). Лента в
-- приложении — как раньше. claim_push_batch отдаёт отправителю название
-- дисциплины (ref.subject_id в учреждении получателя) и этот флаг.
-- =============================================================================

drop function public.claim_push_batch(int);

create function public.claim_push_batch(p_limit int default 100)
returns table (
  id uuid,
  profile_id uuid,
  role text,
  kind text,
  title text,
  body text,
  level text,
  key text,
  subject text,
  hide_content boolean
)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Прочитанные и устаревшие — без отправки
  update public.inbox i
     set push_pending = false
   where i.push_pending
     and (i.read_at is not null or i.created_at < now() - public.push_max_age());

  return query
  with due as (
    select i.id
      from public.inbox i
     where i.push_pending
       and (i.push_claimed_at is null or i.push_claimed_at < now() - public.push_lease())
       and (i.key is null or not exists (
         select 1 from public.inbox o
          where o.profile_id = i.profile_id and o.key = i.key
            and o.push_sent_at > now() - public.push_merge_pause()
       ))
     order by i.created_at
     limit greatest(1, least(coalesce(p_limit, 100), 500))
     for update of i skip locked
  ),
  claimed as (
    update public.inbox i
       set push_claimed_at = now()
      from due
     where i.id = due.id
    returning i.id, i.profile_id, i.kind, i.title, i.body, i.ref, i.key
  )
  select c.id, c.profile_id, p.role::text, c.kind, c.title, c.body,
         c.ref ->> 'level', c.key,
         case when c.ref ? 'subject_id' and p.institution_id is not null
              then public.subject_name(p.institution_id, c.ref ->> 'subject_id') end,
         coalesce(p.settings ->> 'pushHideContent', '') <> 'false'
    from claimed c
    join public.profiles p on p.id = c.profile_id;
end;
$$;

revoke execute on function public.claim_push_batch(int) from public, anon, authenticated;
