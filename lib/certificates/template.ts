/**
 * Справки студента: поля шаблона, текст по умолчанию, подстановка и проверки.
 * Общий модуль браузера и сервера (сборка PDF — lib/certificates/pdf.ts).
 * Данные на момент выдачи собирает база (public.certificate_fields, миграция
 * 20261111120100_certificates) — здесь только их текст. ИИН в справку не
 * выводится никогда: такого поля нет.
 */
import type { Database } from "@/lib/data/types";

/** Поле шаблона {…} → ключ данных справки (certificate_fields). */
export const CERTIFICATE_FIELDS = [
  { token: "ФИО", key: "full_name" },
  { token: "курс", key: "course" },
  { token: "группа", key: "group" },
  { token: "специальность", key: "specialty" },
  { token: "форма обучения", key: "study_form" },
  { token: "основа обучения", key: "funding" },
  { token: "учебный год", key: "academic_year" },
  { token: "дата", key: "date" },
  { token: "номер", key: "number" },
  { token: "учреждение", key: "institution" },
] as const;
export type CertificateToken = (typeof CERTIFICATE_FIELDS)[number]["token"];

/** Данные справки — как отдаёт public.certificate_fields (коды из базы). */
export type CertificateFields = {
  full_name: string;
  course: number | null;
  group: string | null;
  specialty: string | null;
  /** full_time | part_time | evening | distance */
  study_form: string | null;
  /** grant | paid */
  funding: string | null;
  /** Год начала учебного года */
  academic_year: number | null;
  institution: string;
  number: string;
  /** ДД.ММ.ГГГГ (Алматы) */
  date: string;
};

export const DEFAULT_CERTIFICATE_TEMPLATE =
  "Настоящая справка выдана {ФИО} в том, что он(а) действительно обучается в {учреждение} на {курс} курсе по специальности {специальность}, форма обучения — {форма обучения}, основа обучения — {основа обучения}. Справка выдана для предъявления по месту требования.";

/** = certificate_templates_body_length */
export const CERTIFICATE_TEMPLATE_MAX = 4000;
/** = public.certificate_daily_limit() */
export const CERTIFICATE_DAILY_LIMIT = 10;
/** Печать и подпись: PNG до 1 МБ (бакет certificate-assets) */
export const CERTIFICATE_ASSET_MAX_BYTES = 1024 * 1024;
export const CERTIFICATE_ASSET_TYPE = "image/png";
/** Код проверки: 20 символов без похожих (certificate_code()) */
export const CERTIFICATE_CODE_RE = /^[2-9A-HJ-NP-Z]{20}$/;
export const CERTIFICATES_NOT_CONFIGURED =
  "Справки пока не настроены учебной частью";

const STUDY_FORM_TEXT: Record<string, string> = {
  full_time: "очная",
  part_time: "заочная",
  evening: "вечерняя",
  distance: "дистанционная",
};
const FUNDING_TEXT: Record<string, string> = {
  grant: "грант",
  paid: "платная",
};

/** Текст каждого поля: пустое — «не указана» / «—». */
export function certificateValues(
  f: CertificateFields,
): Record<CertificateToken, string> {
  return {
    ФИО: f.full_name,
    курс: f.course === null ? "—" : String(f.course),
    группа: f.group ?? "—",
    специальность: f.specialty ?? "не указана",
    "форма обучения":
      (f.study_form && STUDY_FORM_TEXT[f.study_form]) ?? "не указана",
    "основа обучения": (f.funding && FUNDING_TEXT[f.funding]) ?? "не указана",
    "учебный год":
      f.academic_year === null
        ? "—"
        : `${f.academic_year}–${f.academic_year + 1}`,
    дата: f.date,
    номер: f.number,
    учреждение: f.institution,
  };
}

const TOKEN_RE = /\{([^{}]*)\}/g;
const TOKENS = new Set<string>(CERTIFICATE_FIELDS.map((f) => f.token));

/** Текст справки: поля {…} заменены данными. */
export function renderCertificateText(template: string, f: CertificateFields) {
  const values = certificateValues(f);
  return template
    .trim()
    .replace(TOKEN_RE, (all, token: string) =>
      TOKENS.has(token) ? values[token as CertificateToken] : all,
    );
}

/** Ошибка шаблона или null — как certificate_templates_validate в базе. */
export function templateError(body: string): string | null {
  if (!body.trim()) return "Введите текст справки";
  if (body.trim().length > CERTIFICATE_TEMPLATE_MAX)
    return `Текст — не длиннее ${CERTIFICATE_TEMPLATE_MAX} символов`;
  const unknown = [
    ...new Set(
      [...body.matchAll(TOKEN_RE)]
        .map((m) => m[1])
        .filter((t) => !TOKENS.has(t)),
    ),
  ];
  return unknown.length
    ? `В шаблоне неизвестные поля: ${unknown.map((t) => `{${t}}`).join(", ")}`
    : null;
}

/** Печать или подпись: PNG до 1 МБ. */
export function assetError(file: Pick<File, "type" | "size">): string | null {
  if (file.type !== CERTIFICATE_ASSET_TYPE)
    return "Нужен PNG (лучше с прозрачным фоном)";
  if (file.size > CERTIFICATE_ASSET_MAX_BYTES) return "Файл больше 1 МБ";
  return null;
}

/** «ДД.ММ.ГГГГ» по Алматы. */
export function certificateDate(at: Date) {
  return at.toLocaleDateString("ru-RU", {
    timeZone: "Asia/Almaty",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * Данные справки из снимка базы — для предпросмотра у админа (выдачу
 * считает база: certificate_fields). Номер — образец.
 */
export function previewFields(
  db: Pick<Database, "students" | "groups" | "specialties" | "institution">,
  studentId: string,
  now = new Date(),
): CertificateFields | null {
  const s = db.students.find((x) => x.id === studentId);
  if (!s) return null;
  const g = db.groups.find((x) => x.id === s.group);
  const sp = g?.specialtyId
    ? db.specialties.find((x) => x.id === g.specialtyId)
    : undefined;
  const study: Record<string, string> = {
    Очная: "full_time",
    Заочная: "part_time",
    Вечерняя: "evening",
    Дистанционная: "distance",
  };
  return {
    full_name: s.name,
    course: g?.course ?? null,
    group: s.group || null,
    specialty: sp ? [sp.code, sp.name].filter(Boolean).join(" ") : null,
    study_form: g?.studyForm ? study[g.studyForm] : null,
    funding:
      s.funding === "Грант" ? "grant" : s.funding === "Платное" ? "paid" : null,
    academic_year: Number(db.institution.semesters[0].start.slice(0, 4)),
    institution: db.institution.name.trim() || "Учреждение",
    number: `${now.getFullYear()}/000000`,
    date: certificateDate(now),
  };
}

/** «Справка_2026-000123.pdf» — имя файла при скачивании. */
export const certificateFileName = (number: string) =>
  `Справка_${number.replace("/", "-")}.pdf`;

/** Ссылка проверки и её подпись для документа: «blvckapp.com/verify/КОД». */
export function verifyLink(code: string, siteUrl: string) {
  const base = siteUrl.replace(/\/+$/, "");
  const url = `${base}/verify/${code}`;
  return { url, label: url.replace(/^https?:\/\//, "") };
}
