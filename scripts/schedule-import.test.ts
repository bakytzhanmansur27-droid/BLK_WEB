/**
 * Импорт расписания из Excel (lib/data/schedule-import.ts): разбор строк,
 * конфликты (как при ручном добавлении), режимы «Добавить» / «Заменить»,
 * выгрузка → загрузка без изменений, копирование группы.
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clearGroupPayload,
  copyGroupRows,
  pairsLabel,
  parseDay,
  parseLessonType,
  parseTable,
  parseTime,
  planSchedule,
  scheduleActivityText,
  scheduleExportRows,
  schedulePayload,
  type Database,
  type Lesson,
  type RawRow,
  type ScheduleImportPayload,
} from "../lib/data";
import { createSeed } from "../lib/data/seed";

/** Запись плана в снимок — как import_schedule в базе (для проверок). */
function apply(db: Database, p: ScheduleImportPayload): Database {
  const removed = new Set(p.delete);
  const changes = new Map(p.update.map((u) => [u.id, u]));
  let n = 0;
  return {
    ...db,
    subjects: [...db.subjects, ...p.subjects],
    rooms: [...db.rooms, ...p.rooms],
    lessons: [
      ...db.lessons
        .filter((l) => !removed.has(l.id))
        .map((l) => {
          const u = changes.get(l.id);
          return u
            ? {
                ...l,
                subjectId: u.subjectId,
                teacherId: u.teacherId,
                roomId: u.roomId,
                type: u.type,
              }
            : l;
        }),
      ...p.insert.map(
        ({ ack, ...l }): Lesson => (void ack, { ...l, id: `new-${++n}` }),
      ),
    ],
  };
}

const rowsOf = (list: Record<string, string>[]): RawRow[] =>
  list.map((values, i) => ({ row: i + 2, values }));

/** Seed + 7 пустых групп, у каждой — свой преподаватель (без пар). */
function withSevenGroups(): Database {
  const db = createSeed();
  return {
    ...db,
    groups: [
      ...db.groups,
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `ИС ${i + 1}-26`,
        course: 1,
        specialtyId: null,
        studyForm: null,
        curatorId: null,
        headmanId: null,
      })),
    ],
    teachers: [
      ...db.teachers,
      ...Array.from({ length: 7 }, (_, i) => ({
        ...db.teachers[0],
        id: `T-IMP-${i + 1}`,
        name: `Импортов Преподаватель ${"АБВГДЕЖ"[i]}`,
        email: `imp.teacher${i + 1}@blk.test`,
        subjectIds: [],
        archivedAt: null,
      })),
    ],
  };
}

describe("разбор ячеек", () => {
  it("день недели — коротко, полностью, с точкой, числом", () => {
    assert.deepEqual(
      ["Пн", "пн.", "Вторник", "СРЕДА", "чет", "5", "Сб", "Вс", "x"].map(
        parseDay,
      ),
      [0, 0, 1, 2, 3, 4, 5, null, null],
    );
  });
  it("время начала — 8:30, 08:30:00, доля суток Excel", () => {
    assert.deepEqual(
      ["8:30", "08:30:00", "0.3541666667", "10.10", "утро"].map(parseTime),
      ["08:30", "08:30", "08:30", "10:10", null],
    );
  });
  it("тип занятия — сокращения, пусто — лекция", () => {
    assert.deepEqual(
      ["", "лек", "Практика", "практ.", "лаб", "семинар"].map(parseLessonType),
      ["Лекция", "Лекция", "Практика", "Практика", "Лабораторная", null],
    );
  });
  it("шапка: нужна «Пара №» или «Начало»", () => {
    const bad = parseTable(
      [["Группа", "День недели", "Дисциплина", "Преподаватель", "Аудитория"]],
      "schedule",
    );
    assert.ok(!bad.ok && /Пара №/.test(bad.error));
    const ok = parseTable(
      [
        ["группа", "день", "время", "дисциплина", "преподаватель", "ауд."],
        ["CS-2401", "Пн", "8:30", "X", "T-001", "402"],
      ],
      "schedule",
    );
    assert.ok(ok.ok);
    assert.equal(ok.rows[0].values["Начало"], "8:30");
  });
});

describe("импорт ~100 пар в 7 групп", () => {
  const db = withSevenGroups();
  const rows = rowsOf(
    Array.from({ length: 100 }, (_, k) => {
      const g = k % 7;
      const n = Math.floor(k / 7); // 0…14
      return {
        Группа: `ИС ${g + 1}-26`,
        "День недели": ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб"][n % 6],
        "Пара №": String(Math.floor(n / 6) + 1),
        Дисциплина: n === 0 ? "Новая дисциплина" : db.subjects[n % 5].name,
        Преподаватель:
          g === 0
            ? `imp.teacher1@blk.test`
            : g === 1
              ? "Импортов П. Б."
              : `T-IMP-${g + 1}`,
        Аудитория: `Каб. ${g + 1}`,
        "Тип занятия": ["лекция", "практика", "лаб"][k % 3],
      };
    }),
  );
  const plan = planSchedule(db, rows, { mode: "add" });

  it("все строки готовы: 100 новых пар, 7 аудиторий и 1 дисциплина будут созданы", () => {
    assert.deepEqual(
      plan.rows
        .filter((r) => !r.ready)
        .map((r) => r.errors.concat(r.conflicts.map((c) => c.text))),
      [],
    );
    assert.equal(plan.insert.length, 100);
    assert.equal(plan.newRooms.length, 7);
    assert.deepEqual(
      plan.newSubjects.map((s) => [s.name, s.credits]),
      [["Новая дисциплина", 5]],
    );
  });

  const after = apply(db, schedulePayload(plan));

  it("выгрузка → загрузка (оба режима) — без изменений", () => {
    const exported = rowsOf(scheduleExportRows(after));
    assert.equal(exported.length, after.lessons.length);
    for (const mode of ["add", "replace"] as const) {
      const again = planSchedule(after, exported, { mode });
      assert.equal(again.insert.length, 0, mode);
      assert.equal(again.update.length, 0, mode);
      assert.equal(again.remove.length, 0, mode);
      assert.equal(again.newSubjects.length + again.newRooms.length, 0, mode);
      assert.equal(again.same, after.lessons.length, mode);
    }
  });

  it("повторный импорт того же файла в режиме «Добавить» не дублирует пары", () => {
    const again = planSchedule(after, rows, { mode: "add" });
    assert.equal(again.insert.length, 0);
    assert.equal(again.same, 100);
  });
});

describe("конфликты — как при ручном добавлении", () => {
  const db = createSeed();
  const busy = db.lessons[0];
  const teacher = db.teachers.find((t) => t.id === busy.teacherId)!;
  const other = db.groups.find((g) => g.id !== busy.group)!.id;
  const free = db.lessons.filter((l) => l.day === 5).length === 0 ? 5 : 4;
  const rows = rowsOf([
    // Преподаватель занят у другой группы в это же время
    {
      Группа: other,
      "День недели": String(busy.day + 1),
      "Пара №": String(busy.slot + 1),
      Дисциплина: db.subjects[0].name,
      Преподаватель: teacher.id,
      Аудитория: "Спортзал",
    },
    // Внутри файла: одна аудитория у двух групп
    {
      Группа: db.groups[0].id,
      "День недели": String(free + 1),
      "Пара №": "6",
      Дисциплина: db.subjects[0].name,
      Преподаватель: db.teachers[1].id,
      Аудитория: "501",
    },
    {
      Группа: db.groups[1].id,
      "День недели": String(free + 1),
      "Пара №": "6",
      Дисциплина: db.subjects[1].name,
      Преподаватель: db.teachers[2].id,
      Аудитория: "501",
    },
  ]);

  it("с существующими парами и внутри файла; без подтверждения строки пропускаются", () => {
    const plan = planSchedule(db, rows, { mode: "add" });
    assert.ok(plan.rows[0].conflicts.some((c) => c.kind === "teacher"));
    assert.equal(plan.rows[0].ready, false);
    assert.equal(plan.rows[1].ready, true);
    assert.ok(plan.rows[2].conflicts.some((c) => c.kind === "room"));
    assert.equal(plan.insert.length, 1);
  });

  it("с подтверждением — сохраняются с ack", () => {
    const plan = planSchedule(db, rows, {
      mode: "add",
      confirmConflicts: true,
    });
    const payload = schedulePayload(plan);
    assert.equal(payload.insert.length, 3);
    assert.deepEqual(
      payload.insert.map((l) => l.ack),
      [true, false, true],
    );
  });
});

describe("замена расписания группы", () => {
  const db = createSeed();
  const group = db.lessons[0].group;
  const own = db.lessons.filter((l) => l.group === group);
  const exported = rowsOf(scheduleExportRows(db, [group]));

  it("та же группа/день/пара — изменение на месте, лишние — удаляются, с отметками — подсчёт", () => {
    // Первая пара — другой тип, последней в файле нет
    const edited = exported.slice(0, -1).map((r, i) =>
      i === 0
        ? {
            ...r,
            values: {
              ...r.values,
              "Тип занятия":
                r.values["Тип занятия"] === "Практика" ? "Лекция" : "Практика",
            },
          }
        : r,
    );
    const plan = planSchedule(db, edited, { mode: "replace" });
    assert.deepEqual(plan.groups, [group]);
    assert.equal(plan.update.length, 1);
    assert.equal(plan.remove.length, 1);
    assert.equal(plan.same, own.length - 2);
    const marked = new Set(db.attendance.map((a) => a.lessonId));
    assert.equal(
      plan.removeWithAttendance,
      plan.remove.filter((l) => marked.has(l.id)).length,
    );
    // Другие группы не трогаются
    const after = apply(db, schedulePayload(plan));
    assert.deepEqual(
      after.lessons
        .filter((l) => l.group !== group)
        .map((l) => l.id)
        .sort(),
      db.lessons
        .filter((l) => l.group !== group)
        .map((l) => l.id)
        .sort(),
    );
  });

  it("очистка группы удаляет только её пары", () => {
    const payload = clearGroupPayload(db, group);
    assert.equal(payload.delete.length, own.length);
    assert.equal(
      scheduleActivityText("clear", [group], 0, 0, own.length),
      `Расписание ${group} очищено: удалено ${pairsLabel(own.length)}`,
    );
  });

  it("копирование в пустую группу: те же пары, конфликты преподавателя и аудитории", () => {
    const target = "Новая 1";
    const withTarget: Database = {
      ...db,
      groups: [
        ...db.groups,
        {
          id: target,
          course: 1,
          specialtyId: null,
          studyForm: null,
          curatorId: null,
          headmanId: null,
        },
      ],
    };
    const rows = copyGroupRows(withTarget, group, target);
    assert.equal(rows.length, own.length);
    const plan = planSchedule(withTarget, rows, { mode: "replace" });
    assert.ok(
      plan.rows.every((r) =>
        r.conflicts.some((c) => c.kind === "teacher" || c.kind === "room"),
      ),
    );
    const confirmed = planSchedule(withTarget, rows, {
      mode: "replace",
      confirmConflicts: true,
    });
    assert.equal(confirmed.insert.length, own.length);
  });
});

describe("ошибки строк", () => {
  const db = createSeed();
  const archived = { ...db.teachers[3], archivedAt: "2026-01-01T00:00:00Z" };
  const twin = { ...db.teachers[4], id: "T-TWIN", email: "twin@blk.test" };
  const dbx: Database = {
    ...db,
    teachers: db.teachers
      .map((t) => (t.id === archived.id ? archived : t))
      .concat(twin),
  };
  const base = {
    Группа: db.groups[0].id,
    "День недели": "Сб",
    "Пара №": "6",
    Дисциплина: db.subjects[0].name,
    Преподаватель: db.teachers[0].id,
    Аудитория: "Спортзал",
  };
  const plan = planSchedule(
    dbx,
    rowsOf([
      { ...base, Группа: "НЕТ-1" },
      { ...base, "День недели": "Вс" },
      { ...base, "Пара №": "9" },
      { ...base, "Пара №": "1", Начало: "10:00" },
      { ...base, Преподаватель: "Неизвестный Н. Н." },
      { ...base, Преподаватель: twin.name },
      { ...base, Преподаватель: archived.id },
      { ...base, Аудитория: "" },
      { ...base, "Тип занятия": "семинар" },
    ]),
    { mode: "add", createRooms: false },
  );
  const err = (i: number) => plan.rows[i].errors.join(" ");

  it("неизвестная группа, день, номер пары, время, преподаватель, тип", () => {
    assert.match(err(0), /Группы «НЕТ-1» нет в системе/);
    assert.match(err(1), /День «Вс»/);
    assert.match(err(2), /номер от 1 до 6/);
    assert.match(err(3), /начинается в 08:30, а не в 10:00/);
    assert.match(err(4), /не найден — укажите ID, email или ФИО/);
    assert.match(err(5), /Несколько преподавателей/);
    assert.match(err(6), /в архиве/);
    assert.match(err(7), /Не указана аудитория/);
    assert.match(err(8), /Тип «семинар»/);
  });

  it("без создания справочников — новая аудитория — ошибка", () => {
    const p = planSchedule(dbx, rowsOf([{ ...base, Аудитория: "Каб. 99" }]), {
      mode: "add",
      createRooms: false,
    });
    assert.match(p.rows[0].errors.join(), /Аудитории «Каб. 99» нет/);
  });
});
