-- =============================================================================
-- Реквизиты для оплаты обучения: текст учреждения (банк, счёт / Kaspi,
-- получатель, назначение платежа), до 1000 символов.
--
--   * institution_settings.payment_details — строка настроек учреждения;
--     пусто — не заданы (студент видит «Оплата — по реквизитам учебной части»).
--     Это реквизиты учреждения, не данные студентов и не карты.
--   * Читают все вошедшие своего учреждения (политика «institution: read» +
--     restrictive «institution: own»), меняет только админ своего учреждения
--     («institution: admin updates»; право update — только на эту колонку
--     вдобавок к прежним).
--   * Изменение пишется в audit_log — триггер institution_settings_after
--     (строка настроек целиком; в ленте — «реквизиты для оплаты»).
--   * В cabinet_snapshot не входит: кабинет читает реквизиты отдельным
--     запросом на экране «Оплата» (lib/data/payments-api.ts).
--
-- ПОРЯДОК ВЫКАТА: после 20261112120000_tuition_payments, до деплоя кода. Код
-- без миграции: админу в «Учреждение» → «Оплата» — «Функция появится после
-- обновления базы данных», студенту — прежняя надпись. Миграция без кода:
-- колонка пустая, старый клиент её не знает.
-- Проверки: раздел payment_details в scripts/rls-test.sql, db:verify-seed.
-- =============================================================================

alter table public.institution_settings
  add column payment_details text not null default ''
    constraint institution_settings_payment_details_length
      check (char_length(payment_details) <= 1000);

grant update (payment_details) on public.institution_settings to authenticated;
