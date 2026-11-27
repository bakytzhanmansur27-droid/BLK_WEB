-- =============================================================================
-- Перемешивание вариантов в подготовке к экзамену.
--
--   * exams.shuffle_options — «Перемешивать варианты» (по умолчанию да):
--     порядок вопросов и вариантов перемешивает клиент на каждую попытку
--     (lib/exams/shuffle.ts), ответ уходит в базу в исходных индексах —
--     check_exam_answer / submit_exam_practice не меняются.
--   * Меняет редактор экзамена (exam_bank_editor: админ или назначенный
--     преподаватель) — RPC set_exam_shuffle; студенту значение приходит в
--     exam_practice_pool (shuffle_options).
--
-- ПОРЯДОК ВЫКАТА: после 20261130130000_exam_bank_limits, до или после кода.
-- Код без миграции: пул без shuffle_options — перемешивание включено,
-- переключатель — «Функция появится…». Миграция без кода: старый клиент
-- лишний ключ пула не читает.
-- Проверки: раздел exam_shuffle в scripts/rls-test.sql.
-- =============================================================================

alter table public.exams
  add column if not exists shuffle_options boolean not null default true;

create or replace function public.exam_practice_pool(p_exam uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_inst uuid := public.current_institution();
  v_questions jsonb;
begin
  if public.exam_access(p_exam) is null then
    raise exception 'Экзамен не найден' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.question_id, 'position', p.q_position, 'text', p.text,
           'options', p.options, 'topic', p.topic)
           order by p.q_position, p.question_id), '[]'::jsonb)
    into v_questions
    from public.exam_bank_pool(v_inst, p_exam) p;
  return jsonb_build_object(
    'published', exists (select 1 from public.exam_banks b
                          where b.institution_id = v_inst and b.exam_id = p_exam
                            and b.status = 'published'),
    'shuffle_options', coalesce((select e.shuffle_options from public.exams e
                                  where e.institution_id = v_inst and e.id = p_exam), true),
    'questions', v_questions);
end;
$$;

-- «Перемешивать варианты» — админ учреждения или назначенный преподаватель
create function public.set_exam_shuffle(p_exam uuid, p_on boolean)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_on is null or not public.exam_bank_editor(p_exam) then
    raise exception 'Нет доступа к этому экзамену' using errcode = '42501';
  end if;
  update public.exams set shuffle_options = p_on
   where institution_id = public.current_institution() and id = p_exam;
  return p_on;
end;
$$;
revoke execute on function public.set_exam_shuffle(uuid, boolean) from public, anon;
grant execute on function public.set_exam_shuffle(uuid, boolean) to authenticated;
