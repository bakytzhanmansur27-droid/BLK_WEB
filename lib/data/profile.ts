/**
 * Профиль аккаунта: настройки, аватар.
 * В базе — profiles.settings / students.avatar_path
 * (supabase/migrations/20261008120000_student_profile.sql).
 */
import { CONTACTS } from "@/lib/contacts";
import { tr, lazyMap } from "@/lib/i18n";

export type LanguageSetting = "ru" | "kk";
/**
 * Типы уведомлений, которые можно выключить (profiles.settings.notify).
 * Соответствие типам ленты — notify_setting() в миграции
 * 20261020120000_notifications и NOTIFY_SETTING_OF в lib/data/inbox.ts.
 * Объявления не выключаются.
 */
export const NOTIFY_KINDS = [
  "grades",
  "lessonScores",
  "assignments",
  "tests",
  "attendance",
  "deadlines",
  "submissions",
] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];

export const NOTIFY_LABEL: Record<NotifyKind, string> = lazyMap(() => ({
  grades: tr("errors.profile.ocenki_rk_ekzamen"),
  lessonScores: tr("errors.profile.ocenki_za_zanyatiya"),
  assignments: tr("errors.profile.zadaniya_i_proverka_rabot"),
  tests: tr("errors.profile.testy_i_razbory"),
  attendance: tr("errors.profile.propuski"),
  deadlines: tr("errors.profile.dedlayny_za_24_chasa"),
  submissions: tr("errors.profile.novye_sdachi_rabot"),
}));

/** Какие типы показывать в настройках роли. */
export const STUDENT_NOTIFY_KINDS: NotifyKind[] = [
  "grades",
  "lessonScores",
  "assignments",
  "tests",
  "attendance",
  "deadlines",
];
export const TEACHER_NOTIFY_KINDS: NotifyKind[] = ["submissions"];

/**
 * Настройки приложения. Темы нет — только тёмная (фирменный стиль); старый
 * ключ theme в profiles.settings игнорируется и исчезает при следующем сохранении.
 */
export type AppSettings = {
  notify: Record<NotifyKind, boolean>;
  language: LanguageSetting;
  /**
   * Push об оценках на экране блокировки — без баллов: «Новая оценка по
   * <дисциплина>» (lockScreenText в lib/push/shared.ts). По умолчанию включено.
   */
  pushHideContent: boolean;
  /** Когда открывал «Оценки» (ISO) — оценки позже считаются новыми */
  gradesSeenAt?: string;
};

export const DEFAULT_SETTINGS: AppSettings = {
  notify: {
    grades: true,
    lessonScores: true,
    assignments: true,
    tests: true,
    attendance: true,
    deadlines: true,
    submissions: true,
  },
  language: "ru",
  pushHideContent: true,
};

/** Настройки из базы (jsonb, могут быть неполными) → полный объект. */
export function readSettings(raw: unknown): AppSettings {
  const s = (raw ?? {}) as Partial<AppSettings>;
  const saved = (s.notify ?? {}) as Partial<Record<string, unknown>>;
  return {
    // Только известные типы; не false — включено (как в notify())
    notify: Object.fromEntries(
      NOTIFY_KINDS.map((k) => [k, saved[k] !== false]),
    ) as Record<NotifyKind, boolean>,
    language: s.language === "kk" ? "kk" : "ru",
    // Не false — скрывать (как claim_push_batch в базе)
    pushHideContent: s.pushHideContent !== false,
    ...(typeof s.gradesSeenAt === "string"
      ? { gradesSeenAt: s.gradesSeenAt }
      : {}),
  };
}

/**
 * Профиль аккаунта для настроек. Ника нет: везде — ФИО (колонка
 * profiles.nickname осталась в базе, клиент её не читает и не пишет).
 */
export type MyProfile = {
  email: string;
  settings: AppSettings;
};

/** Размер аватара после обрезки (квадрат, показывается кругом). */
export const AVATAR_SIZE = 300;

/** Адрес поддержки — единственное место; «Связаться с поддержкой» и др. */
export const SUPPORT_EMAIL: string = CONTACTS.email;
/**
 * Версия из package.json — подставляет сборка (`env` в next.config.ts),
 * вручную не задаётся. Вне сборки Next (скрипты, тесты) — «dev».
 */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";
