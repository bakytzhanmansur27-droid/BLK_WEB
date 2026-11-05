/**
 * Импорт расписания из Excel: одна строка — одна пара. Разбор строк
 * (группа, день, пара или время начала, дисциплина, преподаватель,
 * аудитория, тип), план записи (добавить / изменить / без изменений /
 * удалить), конфликты — тем же lessonConflictDetails(), что при ручном
 * добавлении, по итоговому расписанию (с уже существующими парами и
 * строками файла). Чистые функции: предпросмотр, демо-режим и тесты.
 * Запись — RPC import_schedule (миграция 20261029120000_schedule_import).
 */
import { DAYS, slots } from "./calendar";
import { sameCode } from "./codes";
import {
  compareGroupCodes,
  findGroupByCode,
  normalizeGroupCode,
} from "./groups";
import type { RawRow } from "./import";
import {
  lessonConflictDetails,
  roomName,
  shortName,
  subjectName,
  type LessonConflict,
} from "./selectors";
import {
  LESSON_TYPES,
  type Database,
  type Lesson,
  type LessonInput,
  type LessonType,
  type Room,
  type Subject,
} from "./types";
import { tr } from "@/lib/i18n";
import { matchValue } from "@/lib/i18n/values";

export const SCHEDULE_DEFAULT_CREDITS = 5;
export const SCHEDULE_DEFAULT_CAPACITY = 30;

export type ScheduleMode = "add" | "replace";

export type ScheduleImportOptions = {
  /** add — к текущему; replace — расписание групп из файла заменяется */
  mode: ScheduleMode;
  /** Создавать дисциплины, которых нет в справочнике (по умолчанию — да) */
  createSubjects?: boolean;
  /** Создавать аудитории, которых нет (по умолчанию — да) */
  createRooms?: boolean;
  /** Кредиты новых дисциплин */
  subjectCredits?: number;
  /** Вместимость новых аудиторий */
  roomCapacity?: number;
  /** Сохранять пары с конфликтами (иначе такие строки пропускаются) */
  confirmConflicts?: boolean;
};

export type PlannedLesson = {
  input: LessonInput;
  /** insert — новая пара; update — та же группа/день/пара (replace); same — уже есть */
  action: "insert" | "update" | "same";
  /** Пара в базе (update / same) */
  lessonId?: string;
};

export type ScheduleRow = RawRow & {
  errors: string[];
  conflicts: LessonConflict[];
  /** Разобранная пара (если ошибок нет) */
  lesson: PlannedLesson | null;
  /** Будет записана (нет ошибок; конфликтов нет или они подтверждены) */
  ready: boolean;
};

export type NewSubject = Subject & { key: string; rows: number };
export type NewRoom = Room & { key: string; rows: number };

export type SchedulePlan = {
  rows: ScheduleRow[];
  /** Новые дисциплины и аудитории, на которые ссылаются готовые строки */
  newSubjects: NewSubject[];
  newRooms: NewRoom[];
  /** replace: группы, чьё расписание заменяется */
  groups: string[];
  insert: PlannedLesson[];
  update: PlannedLesson[];
  same: number;
  /** replace: пары, которых нет в файле, — удаляются */
  remove: Lesson[];
  /** …из них с отметками посещаемости (удалятся вместе с парой) */
  removeWithAttendance: number;
};

/** То, что уходит в api.importSchedule (и RPC import_schedule). */
export type ScheduleImportPayload = {
  source: "import" | "copy" | "clear";
  groups: string[];
  subjects: Subject[];
  rooms: Room[];
  delete: string[];
  update: (Omit<LessonInput, "day" | "slot" | "group"> & {
    id: string;
    ack: boolean;
  })[];
  insert: (LessonInput & { ack: boolean })[];
};

export type ScheduleImportReport = {
  inserted: number;
  updated: number;
  deleted: number;
  subjects: number;
  rooms: number;
};

// ─── Разбор ячеек ──────────────────────────────────────────────────────────

const norm = (v: string) => v.replace(/\s+/g, " ").trim();
const nameKey = (v: string) => norm(v).toLowerCase();
/** «Сарсенбаев Б.К.» = «Сарсенбаев Б. К.» */
const compactKey = (v: string) => v.toLowerCase().replace(/[\s.]+/g, "");

/** Русские дни принимаются на любом языке: файл мог выгрузить другой админ. */
const RU_DAYS = [
  "понедельник",
  "вторник",
  "среда",
  "четверг",
  "пятница",
  "суббота",
];
const RU_SHORT_DAYS = ["пн", "вт", "ср", "чт", "пт", "сб"];

/** «Пн», «пн.», «Понедельник», «понед», «1» → 0…5; null — не день. */
export function parseDay(raw: string): number | null {
  const v = nameKey(raw).replace(/\.$/, "");
  if (!v) return null;
  if (/^[1-6]$/.test(v)) return Number(v) - 1;
  const i = DAYS.findIndex(
    (d, n) =>
      d.short.toLowerCase() === v ||
      d.full.toLowerCase() === v ||
      RU_SHORT_DAYS[n] === v ||
      (v.length >= 3 &&
        (d.full.toLowerCase().startsWith(v) || RU_DAYS[n].startsWith(v))),
  );
  return i < 0 ? null : i;
}

/** «8:30», «08:30», «08:30:00», Excel-доля суток «0.354166…» → «08:30». */
export function parseTime(raw: string): string | null {
  const v = raw.trim();
  if (/^0?\.\d+$/.test(v) || /^0(\.\d+)?$/.test(v)) {
    const minutes = Math.round(Number(v) * 24 * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(v);
  if (!m) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

/** «Лекция», «лек», «практ.», «лаб» → тип; пусто — Лекция; null — неизвестно. */
export function parseLessonType(raw: string): LessonType | null {
  const v = nameKey(raw).replace(/\.$/, "");
  if (!v) return "Лекция";
  return (
    matchValue(raw, LESSON_TYPES) ??
    LESSON_TYPES.find((t) => t.toLowerCase().startsWith(v.slice(0, 3))) ??
    null
  );
}

/** Номер пары (1…) или время начала → индекс в slots(); строка — ошибка. */
function parseSlot(pairRaw: string, startRaw: string): number | string {
  const list = slots();
  const pair = pairRaw.trim();
  const start = startRaw.trim();
  let bySlot: number | null = null;
  if (pair) {
    const m = /^(\d+)(?:\.0+)?(?:\s*пара)?$/i.exec(pair);
    const n = m ? Number(m[1]) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > list.length)
      return tr("common.admin_schedule_import.para_nomer_ot_1_do", { pair, count: list.length });
    bySlot = n - 1;
  }
  let byTime: number | null = null;
  if (start) {
    const time = parseTime(start);
    byTime = time ? list.findIndex((s) => s.start === time) : -1;
    if (byTime < 0)
      return tr("common.admin_schedule_import.vremya_net_takoy_pary_v", { start, join: list.map((s) => s.start).join(", ") });
  }
  if (bySlot === null && byTime === null)
    return tr("common.admin_schedule_import.ne_ukazan_nomer_pary_ili");
  if (bySlot !== null && byTime !== null && bySlot !== byTime)
    return tr("common.admin_schedule_import.para_nachinaetsya_v_a_ne", { value: bySlot + 1, start: list[bySlot].start, start2: start });
  return (bySlot ?? byTime)!;
}

/** Преподаватель по ID, email, ФИО или «Фамилия И. О.»; строка — ошибка. */
export function findTeacher(
  db: Pick<Database, "teachers">,
  raw: string,
): string | { id: string } {
  const v = norm(raw);
  if (!v) return tr("common.admin_schedule_import.ne_ukazan_prepodavatel");
  const key = v.toLowerCase();
  const compact = compactKey(v);
  const byId = db.teachers.find((t) => sameCode(t.id, v));
  const matches = byId
    ? [byId]
    : db.teachers.filter(
        (t) =>
          t.email.toLowerCase() === key ||
          nameKey(t.name) === key ||
          compactKey(shortName(t.name)) === compact,
      );
  if (!matches.length)
    return tr("common.admin_schedule_import.prepodavatel_ne_nayden_ukazhite_id", { v });
  if (matches.length > 1)
    return tr("common.admin_schedule_import.neskolko_prepodavateley_ukazhite_id", { v, join: matches.map((t) => t.id).join(", ") });
  if (matches[0].archivedAt) return tr("common.admin_schedule_import.prepodavatel_v_arhive", { id: matches[0].id });
  return { id: matches[0].id };
}

/** Свободный код новой дисциплины: S-001, S-002… (без учёта регистра). */
export function nextSubjectIds(taken: string[], count: number) {
  const busy = new Set(taken.map((t) => t.toLowerCase()));
  const out: string[] = [];
  for (let n = 1; out.length < count; n++) {
    const id = `S-${String(n).padStart(3, "0")}`;
    if (!busy.has(id.toLowerCase())) out.push(id);
  }
  return out;
}

/** Код новой аудитории — её название, занят — «название-2». */
function nextRoomCode(taken: Set<string>, name: string) {
  let id = name;
  for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${name}-${n}`;
  taken.add(id.toLowerCase());
  return id;
}

const sameLesson = (a: LessonInput, b: LessonInput) =>
  a.day === b.day &&
  a.slot === b.slot &&
  a.group === b.group &&
  a.subjectId === b.subjectId &&
  a.teacherId === b.teacherId &&
  a.roomId === b.roomId &&
  a.type === b.type;

// ─── План ──────────────────────────────────────────────────────────────────

/**
 * Строки файла → план записи. Конфликты считаются по итоговому
 * расписанию: существующие пары (в режиме replace — без пар групп из
 * файла) + уже принятые строки файла выше. Строка с конфликтом готова
 * только при options.confirmConflicts.
 */
export function planSchedule(
  db: Database,
  rows: RawRow[],
  options: ScheduleImportOptions,
): SchedulePlan {
  const createSubjects = options.createSubjects !== false;
  const createRooms = options.createRooms !== false;
  const credits = options.subjectCredits ?? SCHEDULE_DEFAULT_CREDITS;
  const capacity = options.roomCapacity ?? SCHEDULE_DEFAULT_CAPACITY;

  // Новые дисциплины и аудитории — по названию без учёта регистра
  const subjects = new Map<string, NewSubject>();
  const rooms = new Map<string, NewRoom>();
  const subjectIds = nextSubjectIds(
    db.subjects.map((s) => s.id),
    rows.length,
  );
  const roomCodes = new Set(db.rooms.map((r) => r.id.toLowerCase()));

  type Parsed = RawRow & { errors: string[]; input: LessonInput | null };
  const parsed: Parsed[] = rows.map((raw) => {
    const v = raw.values;
    const errors: string[] = [];

    const groupCode = normalizeGroupCode(v["Группа"] ?? "");
    const group = groupCode ? findGroupByCode(db.groups, groupCode) : null;
    if (!groupCode) errors.push(tr("common.admin_import.ne_ukazana_gruppa"));
    else if (!group)
      errors.push(
        tr("common.admin_schedule_import.gruppy_net_v_sisteme_sozdayte", { groupCode }),
      );

    const dayRaw = v["День недели"] ?? "";
    const day = parseDay(dayRaw);
    if (!dayRaw.trim()) errors.push(tr("common.admin_schedule_import.ne_ukazan_den_nedeli"));
    else if (day === null)
      errors.push(tr("common.admin_schedule_import.den_pn_vt_sr_cht", { trim: dayRaw.trim() }));

    const slot = parseSlot(v["Пара №"] ?? "", v["Начало"] ?? "");
    if (typeof slot === "string") errors.push(slot);

    const subjectRaw = norm(v["Дисциплина"] ?? "");
    let subjectId: string | null = null;
    if (!subjectRaw) errors.push(tr("common.admin_schedule_import.ne_ukazana_disciplina"));
    else {
      const found =
        db.subjects.find((s) => nameKey(s.name) === subjectRaw.toLowerCase()) ??
        db.subjects.find((s) => sameCode(s.id, subjectRaw));
      if (found) subjectId = found.id;
      else if (!createSubjects)
        errors.push(tr("common.admin_schedule_import.discipliny_net_v_spravochnike", { subjectRaw }));
      else {
        const key = subjectRaw.toLowerCase();
        if (!subjects.has(key))
          subjects.set(key, {
            key,
            id: subjectIds[subjects.size],
            name: subjectRaw,
            credits,
            rows: 0,
          });
        subjectId = subjects.get(key)!.id;
      }
    }

    const teacher = findTeacher(db, v["Преподаватель"] ?? "");
    if (typeof teacher === "string") errors.push(teacher);

    const roomRaw = norm(v["Аудитория"] ?? "");
    let roomId: string | null = null;
    if (!roomRaw) errors.push(tr("common.admin_schedule_import.ne_ukazana_auditoriya"));
    else {
      const found =
        db.rooms.find((r) => nameKey(r.name) === roomRaw.toLowerCase()) ??
        db.rooms.find((r) => sameCode(r.id, roomRaw));
      if (found) roomId = found.id;
      else if (!createRooms)
        errors.push(tr("common.admin_schedule_import.auditorii_net_v_spravochnike", { roomRaw }));
      else {
        const key = roomRaw.toLowerCase();
        if (!rooms.has(key))
          rooms.set(key, {
            key,
            id: nextRoomCode(roomCodes, roomRaw),
            name: roomRaw,
            capacity,
            building: "Главный корпус",
            type: "Лекционная",
            rows: 0,
          });
        roomId = rooms.get(key)!.id;
      }
    }

    const typeRaw = v["Тип занятия"] ?? "";
    const type = parseLessonType(typeRaw);
    if (!type)
      errors.push(
        tr("common.admin_schedule_import.tip", { trim: typeRaw.trim(), toLowerCase: LESSON_TYPES.join(", ").toLowerCase() }),
      );

    return {
      ...raw,
      errors,
      input: errors.length
        ? null
        : {
            day: day!,
            slot: slot as number,
            group: group!.id,
            subjectId: subjectId!,
            teacherId: (teacher as { id: string }).id,
            roomId: roomId!,
            type: type!,
          },
    };
  });

  // Группы, чьё расписание заменяется: все известные группы из файла
  const scope = new Set(
    options.mode === "replace"
      ? parsed.flatMap((r) => {
          const g = findGroupByCode(
            db.groups,
            normalizeGroupCode(r.values["Группа"] ?? ""),
          );
          return g ? [g.id] : [];
        })
      : [],
  );
  const replaced = db.lessons.filter((l) => scope.has(l.group));
  const matched = new Set<string>();

  // Итоговое расписание для проверки конфликтов: новые справочники — тоже
  const sim: Database = {
    ...db,
    subjects: [...db.subjects, ...[...subjects.values()]],
    rooms: [...db.rooms, ...[...rooms.values()]],
    lessons: db.lessons.filter((l) => !scope.has(l.group)),
  };

  let temp = 0;
  const out: ScheduleRow[] = parsed.map((r) => {
    if (!r.input) return { ...r, conflicts: [], lesson: null, ready: false };
    const input = r.input;
    let lesson: PlannedLesson;
    if (options.mode === "replace") {
      const old = replaced.find(
        (l) =>
          !matched.has(l.id) &&
          l.group === input.group &&
          l.day === input.day &&
          l.slot === input.slot,
      );
      lesson = old
        ? {
            input,
            action: sameLesson(old, input) ? "same" : "update",
            lessonId: old.id,
          }
        : { input, action: "insert" };
    } else {
      const old = db.lessons.find((l) => sameLesson(l, input));
      lesson = old
        ? { input, action: "same", lessonId: old.id }
        : { input, action: "insert" };
    }
    // Без изменений — пара уже в расписании (её конфликт, если есть, уже
    // подтверждён раньше): не проверяем и не теряем при замене
    if (lesson.action === "same") {
      if (lesson.lessonId && !matched.has(lesson.lessonId)) {
        matched.add(lesson.lessonId);
        if (options.mode === "replace")
          sim.lessons = [...sim.lessons, { ...input, id: lesson.lessonId }];
      }
      return { ...r, conflicts: [], lesson, ready: true };
    }

    const id = lesson.lessonId ?? `import:${++temp}`;
    const conflicts = lessonConflictDetails(sim, input, id);
    const ready = !conflicts.length || options.confirmConflicts === true;
    if (ready) {
      if (lesson.lessonId) matched.add(lesson.lessonId);
      sim.lessons = [...sim.lessons, { ...input, id }];
    }
    return { ...r, conflicts, lesson, ready };
  });

  const readyLessons = out.flatMap((r) => (r.ready ? [r.lesson!] : []));
  for (const l of readyLessons) {
    if (l.action === "same") continue;
    for (const s of subjects.values())
      if (s.id === l.input.subjectId) s.rows += 1;
    for (const room of rooms.values())
      if (room.id === l.input.roomId) room.rows += 1;
  }
  const remove = replaced.filter((l) => !matched.has(l.id));
  const withAttendance = new Set(db.attendance.map((a) => a.lessonId));

  return {
    rows: out,
    newSubjects: [...subjects.values()].filter((s) => s.rows > 0),
    newRooms: [...rooms.values()].filter((r) => r.rows > 0),
    groups: [...scope].sort(compareGroupCodes),
    insert: readyLessons.filter((l) => l.action === "insert"),
    update: readyLessons.filter((l) => l.action === "update"),
    same: readyLessons.filter((l) => l.action === "same").length,
    remove,
    removeWithAttendance: remove.filter((l) => withAttendance.has(l.id)).length,
  };
}

/** План → запрос записи. */
export function schedulePayload(
  plan: SchedulePlan,
  source: ScheduleImportPayload["source"] = "import",
): ScheduleImportPayload {
  const ack = (l: PlannedLesson) =>
    plan.rows.some((r) => r.lesson === l && r.conflicts.length > 0);
  // Затронутые группы — для журнала («Расписание скопировано в …»)
  const groups = new Set([
    ...plan.groups,
    ...plan.insert.map((l) => l.input.group),
    ...plan.update.map((l) => l.input.group),
  ]);
  return {
    source,
    groups: [...groups].sort(compareGroupCodes),
    subjects: plan.newSubjects.map(({ id, name, credits }) => ({
      id,
      name,
      credits,
    })),
    rooms: plan.newRooms.map(({ id, name, capacity, building, type }) => ({
      id,
      name,
      capacity,
      building,
      type,
    })),
    delete: plan.remove.map((l) => l.id),
    update: plan.update.map((l) => ({
      id: l.lessonId!,
      subjectId: l.input.subjectId,
      teacherId: l.input.teacherId,
      roomId: l.input.roomId,
      type: l.input.type,
      ack: ack(l),
    })),
    insert: plan.insert.map((l) => ({ ...l.input, ack: ack(l) })),
  };
}

/** Очистить расписание группы: удалить все её пары. */
export function clearGroupPayload(
  db: Database,
  group: string,
): ScheduleImportPayload {
  return {
    source: "clear",
    groups: [group],
    subjects: [],
    rooms: [],
    delete: db.lessons.filter((l) => l.group === group).map((l) => l.id),
    update: [],
    insert: [],
  };
}

// ─── Экспорт и копирование ─────────────────────────────────────────────────

/** Пара → строка файла (колонки шаблона «Расписание»). */
function lessonCells(db: Database, l: Lesson, group = l.group) {
  const teacher = db.teachers.find((t) => t.id === l.teacherId);
  // ФИО читается лучше ID; повторяется у двух — тогда ID
  const name = teacher?.name ?? l.teacherId;
  const twins = db.teachers.filter(
    (t) => nameKey(t.name) === nameKey(name),
  ).length;
  return {
    Группа: group,
    "День недели": DAYS[l.day].short,
    "Пара №": String(l.slot + 1),
    Начало: slots()[l.slot]?.start ?? "",
    Дисциплина: subjectName(db, l.subjectId),
    Преподаватель: twins > 1 || !teacher ? l.teacherId : name,
    Аудитория: roomName(db, l.roomId),
    "Тип занятия": l.type,
  } satisfies Record<string, string>;
}

const byPlace = (a: Lesson, b: Lesson) =>
  compareGroupCodes(a.group, b.group) || a.day - b.day || a.slot - b.slot;

/** Расписание (групп `groups` или всех) в формате шаблона — для выгрузки. */
export function scheduleExportRows(db: Database, groups?: string[]) {
  const only = groups ? new Set(groups) : null;
  return db.lessons
    .filter((l) => !only || only.has(l.group))
    .sort(byPlace)
    .map((l) => lessonCells(db, l));
}

/** Пары группы `from` как строки файла для группы `to` (копирование). */
export function copyGroupRows(
  db: Database,
  from: string,
  to: string,
): RawRow[] {
  return db.lessons
    .filter((l) => l.group === from)
    .sort(byPlace)
    .map((l, i) => ({ row: i + 2, values: lessonCells(db, l, to) }));
}
