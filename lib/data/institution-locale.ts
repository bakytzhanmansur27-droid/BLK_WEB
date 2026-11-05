import { DEFAULT_LOCALE, type Locale, readLocale } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { toDataError } from "./supabase";

/**
 * Язык писем-приглашений учреждения: institution_settings.locale (миграция
 * 20261117120000_locale). Отдельным запросом, не из снимка: код, выкаченный
 * раньше миграции, продолжает работать (язык — русский).
 */
export async function institutionLocale(): Promise<Locale> {
  const { data, error } = await createClient()
    .from("institution_settings")
    .select("locale")
    .maybeSingle();
  if (error) return DEFAULT_LOCALE;
  return readLocale(data?.locale);
}

export async function saveInstitutionLocale(locale: Locale) {
  const supabase = createClient();
  const { data: institution, error: failed } = await supabase.rpc(
    "current_institution",
  );
  if (failed) throw toDataError(failed);
  const { error } = await supabase
    .from("institution_settings")
    .update({ locale })
    .eq("institution_id", institution);
  if (error) throw toDataError(error);
}
