/**
 * Импорт учебного плана из Excel: одна строка — дисциплина в плане группы
 * на семестр (группа, семестр, дисциплина, кредиты, часы, форма контроля,
 * ведущий преподаватель). План записи: новая строка плана / обновление
 * существующей (та же группа × семестр × дисциплина — кредиты, часы, форма
 * контроля, ведущий) / без изменений; дисциплины, которых нет в
 * справочнике, создаются (код S-NNN). Строка с ошибкой пропускается,
 * остальные записываются. Чистые функции: предпросмотр, демо и тесты.
 * Без своей миграции: админ пишет subjects и curriculum под своей сессией
 * (RLS «admin: all»), ограничения — check curriculum (кредиты 1–15, часы
 * 1–900, семестр) и unique (группа, дисциплина, семестр).
 */
import { sameCode } from "./codes";
import { findGroupByCode, normalizeGroupCode } from "./groups";
import type { RawRow } from "./import";
import { findTeacher, nextSubjectIds } from "./schedule-import";
import { shortName } from "./selectors";
import {
  CONTROL_FORMS,
  HOURS_PER_CREDIT,
  SEMESTERS,
  type ControlForm,
  type CurriculumInput,
  type Database,
  type Subject,
} from "./types";
import { tr } from "@/lib/i18n";
import { valueLabel, matchValue } from "@/lib/i18n/values";

export const CREDITS_MIN = 1;
export const CREDITS_MAX = 15;
export const HOURS_MIN = 1;
export const HOURS_MAX = 900;
const SEMESTER_MIN = Math.min(...SEMESTERS);
const SEMESTER_MAX = Math.max(...SEMESTERS);

export type CurriculumRowAction = "insert" | "update" | "same";

export type CurriculumImportRow = RawRow & {
  errors: string[];
  /** Что будет записано (нет ошибок) */
  input: CurriculumInput | null;
  action: CurriculumRowAction | null;
  /** Строка плана в базе (update / same) */
  itemId?: string;
  /** Дисциплины нет в справочнике — будет создана */
  newSubject: boolean;
  /** update: что поменяется — «кредиты 5 → 6» */
  changes: string[];
};

/** Дисциплина, которой нет в справочнике: key — название без регистра. */
export type CurriculumNewSubject = Subject & { key: string; rows: number };

export type CurriculumImportPlan = {
  rows: CurriculumImportRow[];
  /** Новые дисциплины, на которые ссылаются строки без ошибок */
  newSubjects: CurriculumNewSubject[];
  insert: CurriculumInput[];
  update: { id: string; input: CurriculumInput }[];
  same: number;
  /** Строки с ошибками — будут пропущены */
  skipped: number;
};

export type CurriculumImportReport = {
  inserted: number;
  updated: number;
  same: number;
  /** Созданные дисциплины (названия) */
  subjects: string[];
  /** Пропущенные строки: ошибки файла и то, что не приняла база */
  skipped: { row: number; title: string; reasons: string[] }[];
};

// ─── Разбор ячеек ──────────────────────────────────────────────────────────

const norm = (v: string) => v.replace(/\s+/g, " ").trim();

/** Целое из ячейки: «5», «5.0», «5,0», «2 семестр»; null — пусто, NaN — не число. */
function parseWhole(raw: string, suffix?: RegExp): number | null {
  let v = norm(raw).toLowerCase();
  if (!v) return null;
  if (suffix) v = v.replace(suffix, "").trim();
  if (!/^\d+([.,]0+)?$/.test(v)) return NaN;
  return Number(v.replace(/[.,]0+$/, ""));
}

/** Семестр обучения: «2», «2.0», «2 семестр», «2-й»; null — пусто, NaN — нет. */
export function parseSemester(raw: string): number | null {
  const n = parseWhole(raw, /\s*-?(й|ой)?\s*(семестр|сем\.?)?$/);
  if (n === null || Number.isNaN(n)) return n;
  return n >= SEMESTER_MIN && n <= SEMESTER_MAX ? n : NaN;
}

/** Кредиты 1–15; null — пусто, NaN — не целое или вне диапазона. */
export function parseCredits(raw: string): number | null {
  const n = parseWhole(raw);
  if (n === null || Number.isNaN(n)) return n;
  return n >= CREDITS_MIN && n <= CREDITS_MAX ? n : NaN;
}

/** Часы 1–900; null — пусто, NaN — не целое или вне диапазона. */
export function parseHours(raw: string): number | null {
  const n = parseWhole(raw);
  if (n === null || Number.isNaN(n)) return n;
  return n >= HOURS_MIN && n <= HOURS_MAX ? n : NaN;
}

/**
 * Форма контроля из ячейки (без учёта регистра, ё = е): «Экзамен»,
 * «Диф. зачёт», «Дифференцированный зачет», «Зачёт», «Курсовая»; каз.
 * емтихан, сараланған сынақ, сынақ, курстық жұмыс. Пусто — null, иначе
 * undefined.
 */
export function parseControl(raw: string): ControlForm | null | undefined {
  const v = norm(raw).toLowerCase().replace(/ё/g, "е");
  if (!v) return null;
  const label = matchValue(raw, CONTROL_FORMS);
  if (label) return label;
  if (v.startsWith("экзамен") || v.startsWith("емтихан")) return "Экзамен";
  if (v.startsWith("диф") || v.startsWith("сараланған"))
    return "Дифференцированный зачёт";
  if (v === "зачет" || v === "сынақ") return "Зачёт";
  if (v.startsWith("курсов") || v.startsWith("курстық"))
    return "Курсовая работа";
  return undefined;
}

// ─── План ──────────────────────────────────────────────────────────────────

/**
 * Строки файла → план записи. Дисциплина ищется по названию (регистр и
 * пробелы не важны) или коду; нет — будет создана с кредитами первой её
 * строки. Существующая строка плана (группа × семестр × дисциплина)
 * обновляется: кредиты, часы, форма контроля и ведущий — из файла; пустые
 * часы — кредиты × HOURS_PER_CREDIT, если кредиты поменялись (иначе прежние),
 * пустые форма контроля и преподаватель — не меняются.
 */
export function planCurriculum(
  db: Pick<Database, "groups" | "subjects" | "teachers" | "curriculum">,
  rows: RawRow[],
): CurriculumImportPlan {
  const subjects = new Map<string, CurriculumNewSubject>();
  const subjectIds = nextSubjectIds(
    db.subjects.map((s) => s.id),
    rows.length,
  );
  // Группа × семестр × дисциплина → первая строка файла
  const seen = new Map<string, number>();

  const checked = rows.map((raw): CurriculumImportRow => {
    const v = raw.values;
    const errors: string[] = [];

    const groupCode = normalizeGroupCode(v["Группа"] ?? "");
    const group = groupCode ? findGroupByCode(db.groups, groupCode) : null;
    if (!groupCode) errors.push(tr("common.admin_import.ne_ukazana_gruppa"));
    else if (!group)
      errors.push(
        tr("common.admin_schedule_import.gruppy_net_v_sisteme_sozdayte", { groupCode }),
      );

    const semesterRaw = v["Семестр"] ?? "";
    const semester = parseSemester(semesterRaw);
    if (semester === null) errors.push(tr("common.admin_curriculum_import.ne_ukazan_semestr"));
    else if (Number.isNaN(semester))
      errors.push(
        tr("common.admin_curriculum_import.semestr_nomer_ot_do", { norm: norm(semesterRaw), SEMESTER_MIN, SEMESTER_MAX }),
      );

    const subjectRaw = norm(v["Дисциплина"] ?? "");
    const found = subjectRaw
      ? (db.subjects.find(
          (s) => norm(s.name).toLowerCase() === subjectRaw.toLowerCase(),
        ) ?? db.subjects.find((s) => sameCode(s.id, subjectRaw)))
      : undefined;
    if (!subjectRaw) errors.push(tr("common.admin_schedule_import.ne_ukazana_disciplina"));
    else if (!found && /[\u0000-\u001f\u007f]/.test(subjectRaw))
      errors.push(tr("common.admin_curriculum_import.v_nazvanii_discipliny_est_nedopustimye"));

    const creditsRaw = v["Кредиты"] ?? "";
    const credits = parseCredits(creditsRaw);
    if (credits === null) errors.push(tr("common.admin_curriculum_import.ne_ukazany_kredity"));
    else if (Number.isNaN(credits))
      errors.push(
        tr("common.admin_curriculum_import.kredity_celoe_chislo_ot_do", { norm: norm(creditsRaw), CREDITS_MIN, CREDITS_MAX }),
      );

    const hoursRaw = v["Часы"] ?? "";
    const hours = parseHours(hoursRaw);
    if (Number.isNaN(hours))
      errors.push(
        tr("common.admin_curriculum_import.chasy_celoe_chislo_ot_do", { norm: norm(hoursRaw), HOURS_MIN, HOURS_MAX }),
      );

    const controlRaw = v["Форма контроля"] ?? "";
    const control = parseControl(controlRaw);
    if (control === undefined)
      errors.push(
        tr("common.admin_curriculum_import.forma_kontrolya_dopustimo_ili_pusto", { norm: norm(controlRaw), join: CONTROL_FORMS.join(", ") }),
      );

    let teacherId: string | null = null;
    if (norm(v["Преподаватель"] ?? "")) {
      const teacher = findTeacher(db, v["Преподаватель"]);
      if (typeof teacher === "string") errors.push(teacher);
      else teacherId = teacher.id;
    }

    // Повтор в файле: та же группа, семестр и дисциплина
    if (group && semester && !Number.isNaN(semester) && subjectRaw) {
      const key = `${group.id.toLowerCase()}|${semester}|${found?.id ?? `new:${subjectRaw.toLowerCase()}`}`;
      const first = seen.get(key);
      if (first !== undefined)
        errors.push(
          tr("common.admin_curriculum_import.disciplina_povtoryaetsya_v_plane_na", { id: group.id, semester, first }),
        );
      else seen.set(key, raw.row);
    }

    const base = { ...raw, errors, newSubject: !found && !!subjectRaw };
    if (errors.length)
      return { ...base, input: null, action: null, changes: [] };

    let subjectId = found?.id;
    if (!subjectId) {
      const key = subjectRaw.toLowerCase();
      let fresh = subjects.get(key);
      if (!fresh) {
        fresh = {
          key,
          id: subjectIds[subjects.size],
          name: subjectRaw,
          credits: credits!,
          rows: 0,
        };
        subjects.set(key, fresh);
      }
      fresh.rows += 1;
      subjectId = fresh.id;
    }

    const current = found
      ? db.curriculum.find(
          (c) =>
            c.group === group!.id &&
            c.semester === semester &&
            c.subjectId === found.id,
        )
      : undefined;
    if (!current) {
      const input: CurriculumInput = {
        group: group!.id,
        semester: semester!,
        subjectId,
        teacherId,
        credits: credits!,
        hours: hours ?? credits! * HOURS_PER_CREDIT,
        control: control ?? null,
      };
      return { ...base, input, action: "insert", changes: [] };
    }

    const input: CurriculumInput = {
      group: current.group,
      semester: current.semester,
      subjectId: current.subjectId,
      teacherId: teacherId ?? current.teacherId,
      credits: credits!,
      hours:
        hours ??
        (credits === current.credits
          ? current.hours
          : credits! * HOURS_PER_CREDIT),
      control: control ?? current.control,
    };
    const teacherName = (id: string | null) =>
      id
        ? shortName(db.teachers.find((t) => t.id === id)?.name ?? id)
        : tr("common.admin_curriculum_import.ne_naznachen");
    const changes = [
      input.credits !== current.credits &&
        tr("common.admin_curriculum_import.kredity", { credits: current.credits, credits2: input.credits }),
      input.hours !== current.hours && tr("common.admin_curriculum_import.chasy", { hours: current.hours, hours2: input.hours }),
      input.control !== current.control &&
        tr("common.admin_curriculum_import.kontrol", { value: valueLabel(current.control ?? "—"), control: valueLabel(input.control) }),
      input.teacherId !== current.teacherId &&
        tr("common.admin_curriculum_import.veduschiy", { teacherName: teacherName(current.teacherId), teacherName2: teacherName(input.teacherId) }),
    ].filter((c): c is string => !!c);
    return {
      ...base,
      input,
      action: changes.length ? "update" : "same",
      itemId: current.id,
      changes,
    };
  });

  return {
    rows: checked,
    newSubjects: [...subjects.values()],
    insert: checked.flatMap((r) => (r.action === "insert" ? [r.input!] : [])),
    update: checked.flatMap((r) =>
      r.action === "update" ? [{ id: r.itemId!, input: r.input! }] : [],
    ),
    same: checked.filter((r) => r.action === "same").length,
    skipped: checked.filter((r) => r.errors.length).length,
  };
}

/** Название строки в отчёте: «Философия · ПО-21 · 2 семестр» (как в файле). */
export function curriculumRowTitle(r: Pick<RawRow, "values">) {
  const semester = norm(r.values["Семестр"] ?? "");
  return (
    [
      norm(r.values["Дисциплина"] ?? ""),
      norm(r.values["Группа"] ?? ""),
      semester && tr("common.admin_curriculum_import.semestr", { semester }),
    ]
      .filter(Boolean)
      .join(" · ") || tr("common.admin_curriculum_import.pustaya_stroka")
  );
}

/** Отчёт по плану (до записи): пропущены — строки с ошибками. */
export function curriculumReport(
  plan: CurriculumImportPlan,
): CurriculumImportReport {
  return {
    inserted: plan.insert.length,
    updated: plan.update.length,
    same: plan.same,
    subjects: plan.newSubjects.map((s) => s.name),
    skipped: plan.rows
      .filter((r) => r.errors.length)
      .map((r) => ({
        row: r.row,
        title: curriculumRowTitle(r),
        reasons: r.errors,
      })),
  };
}
