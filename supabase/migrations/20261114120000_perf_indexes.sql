-- Индексы под частые запросы (ускорение, этап 5; docs/perf-baseline.md).
-- Только индексы: данные, права и RLS не меняются. Разбор схемы —
-- npx tsx scripts/perf/index-audit.ts (внешние ключи и колонки политик без
-- индекса). Остальные пробелы, которые он показывает, — редкие пути
-- (удаление профиля, справочника) или самые «пишущие» таблицы, где индекс
-- дороже пользы: см. docs/perf-baseline.md, «База».
--
-- На большой базе create index держит запись в таблицу на время построения.
-- Вне часов занятий это секунды; иначе — по одному в SQL Editor с
-- concurrently (вне транзакции), затем эту миграцию: if not exists пропустит.

-- Лента «Последние действия» на обзоре админа и снимок админки:
-- audit_log order by id desc limit 30 под RLS institution_id = своё.
-- Был только (institution_id, created_at): база шла по первичному ключу
-- с конца и отбрасывала строки других учреждений.
create index if not exists audit_log_institution_id_desc
  on public.audit_log (institution_id, id desc);

-- Видео модулей у преподавателя: RLS «teacher: own» — teacher_id = свой
create index if not exists module_videos_teacher_id_idx
  on public.module_videos (institution_id, teacher_id);

-- Ссылки на дисциплину: «Удалить дисциплину» (restrict) и выборки
-- заданий / тестов / модулей / плана по дисциплине перебирали таблицы
create index if not exists assignments_subject_id_idx
  on public.assignments (institution_id, subject_id);
create index if not exists tests_subject_id_idx
  on public.tests (institution_id, subject_id);
create index if not exists modules_subject_id_idx
  on public.modules (institution_id, subject_id);
create index if not exists curriculum_subject_id_idx
  on public.curriculum (institution_id, subject_id);
