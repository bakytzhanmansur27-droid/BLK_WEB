-- =============================================================================
-- Начат ли тест: после перезагрузки страницы кабинет продолжает тест
-- с остатком по часам сервера, а не предлагает «Начать тест» с полным временем.
-- Только чтение — попытку по-прежнему создаёт start_test().
-- =============================================================================

-- null — студент тест не начинал (или уже сдал); иначе время начала и остаток.
create function public.test_attempt(p_test_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_student text := public.current_student_id();
  v_test public.tests;
  v_started timestamptz;
begin
  if v_student is null then
    return null;
  end if;
  select * into v_test from public.tests where id = p_test_id;
  if not found or v_test.group_id is distinct from public.current_student_group()
     or v_test.status <> 'active' then
    return null;
  end if;
  if exists (select 1 from public.test_results
              where test_id = p_test_id and student_id = v_student) then
    return null;
  end if;

  select started_at into v_started from public.test_attempts
   where test_id = p_test_id and student_id = v_student;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'started_at', v_started,
    'remaining_sec', greatest(0, floor(extract(epoch from
      v_started + make_interval(mins => v_test.time_limit_min) - now())))::int
  );
end;
$$;

revoke execute on function public.test_attempt(uuid) from public, anon;
grant execute on function public.test_attempt(uuid) to authenticated;
