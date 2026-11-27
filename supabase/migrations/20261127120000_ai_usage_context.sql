-- Пилот 27.11: какие источники контекста ушли в модель с вопросом Blink —
-- только флаги и счётчики, без текстов: данные платформы (да / нет), сколько
-- сообщений истории, вложений этого сообщения и прежних, память (on / off /
-- none) и число фактов, было ли короткое продолжение, строгий режим.
-- Пишет lib/ai/usage.ts (logAiUsage) секретным ключом; без колонки запись
-- повторяется без неё — код, выкаченный раньше миграции, работает.

alter table public.ai_usage
  add column if not exists context jsonb
  check (
    context is null
    or (jsonb_typeof(context) = 'object' and pg_column_size(context) <= 512)
  );

comment on column public.ai_usage.context is
  'Источники контекста Blink (флаги и счётчики, без текстов): platform_data, history_n, attachments_n, earlier_n, memory, memory_n, continuation, strict';
