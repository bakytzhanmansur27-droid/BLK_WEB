-- =============================================================================
-- Коды студентов и преподавателей — свободный текст, как код группы
-- (20261026120000_free_group_codes). Формата в базе не было; импорт требовал
-- ST-NNNNN / T-NNN, и автонумерация упиралась в 999 (ST-24999, T-999).
-- Теперь:
--   * импорт принимает любой код (lib/data/codes.ts: codeError);
--   * автокоды — ST-{год}{номер 4+ цифры} и T-{номер 3+ цифры} без предела
--     (assignIds), прежние ST-24002 / T-013 остаются;
--   * правила те же, что у группы: без пробелов по краям и двойных, без
--     управляющих символов, 1–30 символов, уникален в учреждении без учёта
--     регистра.
-- =============================================================================

alter table public.students add constraint students_id_format check (
  char_length(id) between 1 and 30
  and id = btrim(regexp_replace(id, '\s+', ' ', 'g'))
  and id !~ '[[:cntrl:]]'
);
alter table public.teachers add constraint teachers_id_format check (
  char_length(id) between 1 and 30
  and id = btrim(regexp_replace(id, '\s+', ' ', 'g'))
  and id !~ '[[:cntrl:]]'
);

create unique index students_id_ci_key on public.students (institution_id, lower(id));
create unique index teachers_id_ci_key on public.teachers (institution_id, lower(id));
