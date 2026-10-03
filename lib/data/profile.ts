/**
 * Профиль студента в мобильном приложении: ник, настройки, аватар.
 * В базе — profiles.nickname / profiles.settings / students.avatar_path
 * (supabase/migrations/20261008120000_student_profile.sql).
 */

export type LanguageSetting = "ru" | "kk";
export const NOTIFY_KINDS = [
  "deadlines",
  "grades",
  "tests",
  "attendance",
] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];

export const NOTIFY_LABEL: Record<NotifyKind, string> = {
  deadlines: "Дедлайны",
  grades: "Новые оценки",
  tests: "Тесты",
  attendance: "Посещаемость",
};

/**
 * Настройки приложения. Темы нет — только тёмная (фирменный стиль); старый
 * ключ theme в profiles.settings игнорируется и исчезает при следующем сохранении.
 */
export type AppSettings = {
  notify: Record<NotifyKind, boolean>;
  language: LanguageSetting;
  /** Когда открывал «Оценки» (ISO) — оценки позже считаются новыми */
  gradesSeenAt?: string;
};

export const DEFAULT_SETTINGS: AppSettings = {
  notify: { deadlines: true, grades: true, tests: true, attendance: true },
  language: "ru",
};

/** Настройки из базы (jsonb, могут быть неполными) → полный объект. */
export function readSettings(raw: unknown): AppSettings {
  const s = (raw ?? {}) as Partial<AppSettings>;
  return {
    notify: { ...DEFAULT_SETTINGS.notify, ...(s.notify ?? {}) },
    language: s.language === "kk" ? "kk" : "ru",
    ...(typeof s.gradesSeenAt === "string"
      ? { gradesSeenAt: s.gradesSeenAt }
      : {}),
  };
}

export type MyProfile = {
  email: string;
  /** Отображаемое имя для приветствия и шапки; null — имя из ФИО */
  nickname: string | null;
  settings: AppSettings;
};

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 20;

/** Ссылки в нике запрещены — то же правило, что check в profiles.nickname. */
const LINK_RE = /(:\/\/|www\.|[\p{L}\d-]+\.[a-z]{2,})/iu;

/** Текст ошибки или null, если ник подходит (пустой — убрать ник). */
export function nicknameError(nickname: string): string | null {
  const v = nickname.trim();
  if (!v) return null;
  if (v.length < NICKNAME_MIN || v.length > NICKNAME_MAX)
    return `Ник — от ${NICKNAME_MIN} до ${NICKNAME_MAX} символов`;
  if (LINK_RE.test(v)) return "В нике нельзя указывать ссылки";
  return null;
}

/** Размер аватара после обрезки (квадрат, показывается кругом). */
export const AVATAR_SIZE = 300;

export const SUPPORT_EMAIL = "support@blk.edu";
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "0.1.0";
