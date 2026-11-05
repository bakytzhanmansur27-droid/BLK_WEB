import { filePart } from "@/components/teacher/report-export";
import { downloadWorkbook } from "@/components/ui/bulk-bar";
import {
  academicYearLabel,
  CONTROL_FORMS,
  COURSES,
  CREDITS_MAX,
  CREDITS_MIN,
  DAYS,
  HOURS_PER_CREDIT,
  SEMESTERS,
  FUNDINGS,
  groupSpecialty,
  IMPORT_COLUMNS,
  LESSON_TYPES,
  POSITIONS,
  scheduleExportRows,
  slots,
  SPECIALTY_LEVELS,
  STUDENT_STATUSES,
  TEACHER_STATUSES,
  TUITION_IMPORT_COLUMNS,
  type CurriculumImportReport,
  type Database,
  type GroupImportReport,
  type ImportKind,
  type ImportReport,
  type SpecialtyImportReport,
} from "@/lib/data";
import type { Cell } from "@/lib/xlsx";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Колонки «как текст», чтобы Excel не съедал ведущие нули. */
const TEXT_COLUMNS: Record<ImportKind, string[]> = {
  students: ["ID", "ИИН", "Группа"],
  teachers: ["ID", "Телефон"],
};

const textColumns = (kind: ImportKind) =>
  TEXT_COLUMNS[kind].map((c) =>
    (IMPORT_COLUMNS[kind] as readonly string[]).indexOf(c),
  );

/** Справочник рядом: столбцы разной длины на одном листе. */
export function lookupSheet(columns: [string, string[]][]) {
  const height = Math.max(...columns.map(([, values]) => values.length));
  const rows: Cell[][] = Array.from({ length: height }, (_, r) =>
    columns.map(([, values]) => values[r] ?? ""),
  );
  return { name: tr("admin.templates.spravochnik"), header: columns.map(([h]) => h), rows };
}

/**
 * Шаблон для импорта: лист с колонками экспорта (ID и служебные колонки
 * можно оставить пустыми) + лист «Справочник» с допустимыми значениями.
 */
export function downloadTemplate(kind: ImportKind, db: Database) {
  const header = [...IMPORT_COLUMNS[kind]];
  if (kind === "students") {
    downloadWorkbook("template-students", [
      { name: tr("admin.students_view.studenty"), header, rows: [], textColumns: textColumns(kind) },
      lookupSheet([
        ["Группа", db.groups.map((g) => `${g.id}`)],
        [tr("admin.templates.kurs_gruppy"), db.groups.map((g) => String(g.course))],
        [
          tr("admin.templates.specialnost_gruppy"),
          db.groups.map((g) => groupSpecialty(db, g.id)?.name ?? ""),
        ],
        ["Статус", [...STUDENT_STATUSES]],
        ["Основа обучения", [...FUNDINGS]],
        [
          tr("admin.templates.podskazka"),
          [
            tr("admin.templates.obyazatelno_fio_email_gruppa"),
            tr("admin.templates.esli_gruppy_net_ona_budet"),
            tr("admin.templates.kurs_novoy_gruppy_iz_kolonki"),
            tr("admin.templates.id_ostavte_pustym_vydast_sistema"),
            tr("admin.templates.iin_12_cifr_neobyazatelno"),
            tr("admin.templates.osnova_obucheniya_grant_ili_platnoe"),
            tr("admin.templates.kurs_suschestvuyuschey_gruppy_mozhno_ne"),
            tr("admin.templates.status_po_umolchaniyu_aktiven"),
          ],
        ],
      ]),
    ]);
  } else {
    downloadWorkbook("template-teachers", [
      {
        name: tr("admin.teachers_view.prepodavateli"),
        header,
        rows: [],
        textColumns: textColumns(kind),
      },
      lookupSheet([
        ["Кафедра", db.departments.map((d) => d.name)],
        ["Должность", POSITIONS],
        ["Дисциплины", db.subjects.map((s) => s.name)],
        ["Статус", [...TEACHER_STATUSES]],
        [
          tr("admin.templates.podskazka"),
          [
            tr("admin.templates.obyazatelno_fio_email_dolzhnost"),
            tr("admin.templates.kafedra_kak_v_spravochnike_mozhno"),
            tr("admin.templates.id_ostavte_pustym_vydast_sistema"),
            tr("admin.templates.discipliny_cherez_zapyatuyu_kak_v"),
            tr("admin.templates.par_v_nedelyu_ne_zapolnyat"),
            tr("admin.templates.status_po_umolchaniyu_aktiven"),
          ],
        ],
      ]),
    ]);
  }
}

/**
 * Шаблон импорта групп: Группа, Курс, Специальность (код или название из
 * справочника), Куратор (ID или email преподавателя) + «Справочник» —
 * курсы, специальности и работающие преподаватели.
 */
export function downloadGroupsTemplate(db: Database) {
  const working = db.teachers.filter((t) => !t.archivedAt);
  downloadWorkbook("template-groups", [
    {
      name: tr("admin.templates.gruppy"),
      header: [...IMPORT_COLUMNS.groups],
      rows: [],
      // Код группы, специальности и куратора — как текст: «01», «2-23»,
      // «06130100» Excel не превратит в число/дату и не съест ведущий ноль
      textColumns: [0, 2, 3],
    },
    lookupSheet([
      ["Курс", COURSES.map(String)],
      [tr("admin.templates.kod_specialnosti"), db.specialties.map((s) => s.code)],
      ["Специальность", db.specialties.map((s) => s.name)],
      [tr("admin.templates.id_prepodavatelya"), working.map((t) => t.id)],
      ["Преподаватель", working.map((t) => t.name)],
      [tr("admin.templates.email_prepodavatelya"), working.map((t) => t.email)],
      [
        tr("admin.templates.podskazka"),
        [
          tr("admin.templates.obyazatelno_gruppa_kurs"),
          tr("admin.templates.kurs_ot_do", { min: Math.min(...COURSES), max: Math.max(...COURSES) }),
          tr("admin.templates.gruppa_lyuboe_nazvanie_do_30"),
          tr("admin.templates.specialnost_kod_ili_nazvanie_iz"),
          tr("admin.templates.kurator_id_ili_email_prepodavatelya"),
          tr("admin.templates.studentov_dobavte_importom_studentov"),
        ],
      ],
    ]),
  ]);
}

/**
 * Шаблон импорта специальностей: Код, Специальность, Уровень, Срок
 * обучения, Кафедра + «Справочник» — уровни, примеры срока, кафедры.
 */
export function downloadSpecialtiesTemplate(db: Database) {
  downloadWorkbook("template-specialties", [
    {
      name: tr("admin.templates.specialnosti"),
      header: [...IMPORT_COLUMNS.specialties],
      rows: [],
      // Код — как текст: «06130100» Excel не превратит в число без нуля
      textColumns: [0],
    },
    lookupSheet([
      ["Уровень", [...SPECIALTY_LEVELS]],
      [
        "Срок обучения",
        [tr("admin.templates.4_goda"), tr("admin.templates.3_g_10_mes"), tr("admin.templates.2_g_10_mes"), tr("admin.templates.1_g_10_mes")],
      ],
      ["Кафедра", db.departments.map((d) => d.name)],
      [
        tr("admin.templates.podskazka"),
        [
          tr("admin.templates.obyazatelno_specialnost_uroven_srok_obuc"),
          tr("admin.templates.kod_po_klassifikatoru_6b06102_06130100"),
          tr("admin.templates.srok_4_goda_3_g"),
          tr("admin.templates.kafedra_kak_v_spravochnike_mozhno"),
          tr("admin.templates.kod_i_nazvanie_ne_povtoryayutsya"),
        ],
      ],
    ]),
  ]);
}

/**
 * Шаблон импорта учебного плана: Группа, Семестр, Дисциплина, Кредиты,
 * Часы, Форма контроля, Преподаватель + «Справочник» — группы, дисциплины,
 * формы контроля и работающие преподаватели.
 */
export function downloadCurriculumTemplate(db: Database) {
  const working = db.teachers.filter((t) => !t.archivedAt);
  downloadWorkbook("template-curriculum", [
    {
      name: tr("admin.templates.uchebnyy_plan"),
      header: [...IMPORT_COLUMNS.curriculum],
      rows: [],
      // Группа — как текст: «2-23» Excel не превратит в дату
      textColumns: [0],
    },
    lookupSheet([
      ["Группа", db.groups.map((g) => g.id)],
      [tr("admin.templates.kurs_gruppy"), db.groups.map((g) => String(g.course))],
      ["Дисциплина", db.subjects.map((s) => s.name)],
      ["Форма контроля", [...CONTROL_FORMS]],
      ["Преподаватель", working.map((t) => t.name)],
      [tr("admin.templates.email_prepodavatelya"), working.map((t) => t.email)],
      [
        tr("admin.templates.podskazka"),
        [
          tr("admin.templates.odna_stroka_disciplina_v_plane"),
          tr("admin.templates.obyazatelno_gruppa_semestr_disciplina_kr"),
          tr("admin.templates.semestr_nomer_semestra_obucheniya_ot", { min: Math.min(...SEMESTERS), max: Math.max(...SEMESTERS) }),
          tr("admin.templates.kredity_ot_do", { CREDITS_MIN, CREDITS_MAX }),
          tr("admin.templates.chasy_pusto_kredity", { HOURS_PER_CREDIT }),
          tr("admin.templates.discipliny_kotoroy_net_v_spravochnike"),
          tr("admin.templates.disciplina_uzhe_est_v_plane"),
          tr("admin.templates.forma_kontrolya_i_prepodavatel_pusto"),
          tr("admin.templates.prepodavatel_fio_email_ili_id"),
          tr("admin.templates.gruppa_dolzhna_suschestvovat_gruppy_impo"),
        ],
      ],
    ]),
  ]);
}

/** Ошибки импорта учебного плана в .xlsx. */
export function downloadCurriculumErrors(report: CurriculumImportReport) {
  downloadWorkbook("import-errors-curriculum", [
    {
      name: tr("admin.templates.propuscheno"),
      header: [tr("admin.templates.stroka_fayla"), "Дисциплина", tr("admin.templates.prichiny")],
      rows: report.skipped.map((s) => [s.row, s.title, s.reasons.join("; ")]),
    },
  ]);
}

/** Ошибки импорта специальностей в .xlsx. */
export function downloadSpecialtyErrors(report: SpecialtyImportReport) {
  downloadWorkbook("import-errors-specialties", [
    {
      name: tr("admin.templates.propuscheno"),
      header: [tr("admin.templates.stroka_fayla"), "Специальность", tr("admin.templates.prichiny")],
      rows: report.skipped.map((s) => [s.row, s.name, s.reasons.join("; ")]),
    },
  ]);
}

/** Ошибки импорта групп в .xlsx. */
export function downloadGroupErrors(report: GroupImportReport) {
  downloadWorkbook("import-errors-groups", [
    {
      name: tr("admin.templates.propuscheno"),
      header: [tr("admin.templates.stroka_fayla"), "Группа", tr("admin.templates.prichiny")],
      rows: report.skipped.map((s) => [s.row, s.id, s.reasons.join("; ")]),
    },
  ]);
}

/** Ошибки импорта в .xlsx: пропущенные строки и неотправленные приглашения. */
export function downloadErrors(report: ImportReport) {
  const failedInvites = report.added.filter((a) => a.invite.status === "error");
  downloadWorkbook(`import-errors-${report.kind}`, [
    {
      name: tr("admin.templates.propuscheno"),
      header: [tr("admin.templates.stroka_fayla"), "ФИО", "Email", tr("admin.templates.prichiny")],
      rows: report.skipped.map((s) => [
        s.row,
        s.name,
        s.email,
        s.reasons.join("; "),
      ]),
    },
    {
      name: tr("admin.templates.priglasheniya"),
      header: [tr("admin.templates.stroka_fayla"), "ID", "ФИО", "Email", tr("admin.analytics_export.prichina")],
      rows: failedInvites.map((a) => [
        a.row,
        a.id,
        a.name,
        a.invite.email,
        a.invite.message ?? "",
      ]),
    },
  ]);
}

/** Строки расписания (scheduleExportRows) → ячейки в порядке колонок шаблона. */
const scheduleCells = (rows: Record<string, string>[]): Cell[][] =>
  rows.map((r) => IMPORT_COLUMNS.schedule.map((c) => r[c] ?? ""));

/** Справочник расписания: группы, дисциплины, преподаватели, аудитории, звонки. */
function scheduleLookup(db: Database) {
  const working = db.teachers.filter((t) => !t.archivedAt);
  return lookupSheet([
    ["Группа", db.groups.map((g) => g.id)],
    ["Дисциплина", db.subjects.map((s) => s.name)],
    [tr("admin.templates.id_prepodavatelya"), working.map((t) => t.id)],
    ["Преподаватель", working.map((t) => t.name)],
    [tr("admin.templates.email_prepodavatelya"), working.map((t) => t.email)],
    ["Аудитория", db.rooms.map((r) => r.name)],
    [tr("admin.templates.mest"), db.rooms.map((r) => String(r.capacity))],
    ["Пара №", slots().map((_, i) => String(i + 1))],
    ["Начало", slots().map((s) => s.start)],
    [tr("admin.templates.konec"), slots().map((s) => s.end)],
    ["День недели", DAYS.map((d) => `${d.short} — ${d.full}`)],
    ["Тип занятия", [...LESSON_TYPES]],
    [
      tr("admin.templates.podskazka"),
      [
        tr("admin.templates.odna_stroka_odna_para"),
        tr("admin.templates.obyazatelno_gruppa_den_nedeli_para"),
        tr("admin.templates.den_pn_sb_ili_polnostyu"),
        tr("admin.templates.para_nomer_po_zvonkam_uchrezhdeniya"),
        tr("admin.templates.prepodavatel_id_email_ili_fio"),
        tr("admin.templates.novye_discipliny_i_auditorii_budut"),
        tr("admin.templates.tip_lekciya_praktika_ili_lab"),
        tr("admin.templates.gruppa_dolzhna_suschestvovat_gruppy_impo"),
      ],
    ],
  ]);
}

/** Шаблон «Расписание»: пустой лист + справочник. */
export function downloadScheduleTemplate(db: Database) {
  downloadWorkbook("template-schedule", [
    {
      name: tr("admin.templates.raspisanie"),
      header: [...IMPORT_COLUMNS.schedule],
      rows: [],
      // Группа и аудитория — как текст: «2-23» и «101» Excel не испортит
      textColumns: [0, 6],
    },
    scheduleLookup(db),
  ]);
}

/**
 * Текущее расписание (групп `groups` или всех) в формате шаблона —
 * выгрузить → поправить → загрузить обратно.
 */
export function downloadSchedule(db: Database, groups?: string[]) {
  downloadWorkbook(
    groups?.length === 1 ? `schedule-${filePart(groups[0])}` : "schedule",
    [
      {
        name: tr("admin.templates.raspisanie"),
        header: [...IMPORT_COLUMNS.schedule],
        rows: scheduleCells(scheduleExportRows(db, groups)),
        textColumns: [0, 6],
      },
      scheduleLookup(db),
    ],
  );
}

/**
 * Шаблон плана оплаты: строка на студента на платной основе (ID и учебный
 * год уже заполнены), «Сумма», «Скидка», пары «Дата N» / «Сумма N».
 */
export function downloadTuitionTemplate(db: Database, year: number) {
  const paid = db.students
    .filter((s) => s.funding === "Платное" && !s.archivedAt)
    .sort(
      (a, b) =>
        a.group.localeCompare(b.group) || a.name.localeCompare(b.name, "ru"),
    );
  const dateColumns = TUITION_IMPORT_COLUMNS.flatMap((c, i) =>
    c.startsWith("Дата") ? [i] : [],
  );
  downloadWorkbook("template-tuition", [
    {
      name: valueLabel("Оплата"),
      header: [...TUITION_IMPORT_COLUMNS],
      rows: paid.map((s) => [s.id, academicYearLabel(year)]),
      // ID и даты — как текст: Excel не превратит «01.09.2026» в число
      textColumns: [0, 1, ...dateColumns],
    },
    lookupSheet([
      ["Студент (ID)", paid.map((s) => s.id)],
      ["ФИО", paid.map((s) => s.name)],
      ["Группа", paid.map((s) => s.group)],
      [
        tr("admin.templates.podskazka"),
        [
          tr("admin.templates.odna_stroka_plan_studenta_na"),
          tr("admin.templates.obyazatelno_student_id_uchebnyy_god"),
          tr("admin.templates.uchebnyy_god_2026_ili_2026"),
          tr("admin.templates.summa_vsego_k_oplate_za"),
          tr("admin.templates.data_n_summa_n_platezhi"),
          tr("admin.templates.summa_platezhey_summa_skidka_ili"),
          tr("admin.templates.plan_na_etot_god_uzhe"),
          tr("admin.templates.tolko_studenty_na_platnoy_osnove"),
        ],
      ],
    ]),
  ]);
}
