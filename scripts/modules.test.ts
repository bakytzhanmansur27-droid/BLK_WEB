/**
 * Модули курса (lib/data/modules.ts): ссылка YouTube → id ролика, правила
 * названия, модуль по умолчанию (как default_module() в базе), подсказка к
 * РК по контрольной точке (вариант B), демо-API: копия и порядок.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkpointScore,
  defaultModule,
  moduleError,
  teacherModules,
  videoTitleError,
  youtubeId,
  type Database,
} from "../lib/data";
import { createSeed } from "../lib/data/seed";
import { modulePreview } from "../components/teacher/module-preview-data";

describe("ссылка YouTube", () => {
  it("youtu.be, watch?v=, shorts, embed, live, nocookie, без https — id ролика", () => {
    for (const url of [
      "https://youtu.be/dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ?t=42",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
      "youtube.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
      "https://www.youtube.com/live/dQw4w9WgXcQ",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      "  dQw4w9WgXcQ  ",
    ])
      assert.equal(youtubeId(url), "dQw4w9WgXcQ", url);
  });

  it("другие сайты, похожие адреса, javascript: и битый id — null", () => {
    for (const url of [
      "",
      "https://vimeo.com/123456",
      "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
      "https://evil.example/youtu.be/dQw4w9WgXcQ",
      "javascript:alert(1)",
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ<script>",
      "https://www.youtube.com/channel/UCxyz",
    ])
      assert.equal(youtubeId(url), null, url);
  });
});

describe("правила модуля и видео", () => {
  it("название обязательно, до 200 символов, без управляющих; описание до 2000", () => {
    assert.match(moduleError({ title: "  ", description: "" })!, /название/i);
    assert.match(
      moduleError({ title: "x".repeat(201), description: "" })!,
      /200/,
    );
    assert.match(
      moduleError({ title: "a\u0007b", description: "" })!,
      /недопустимые/,
    );
    assert.match(
      moduleError({ title: "Модуль", description: "x".repeat(2001) })!,
      /2000/,
    );
    assert.equal(
      moduleError({
        title: "Модуль 1. Введение",
        description: "Темы\nи ссылки",
      }),
      null,
    );
    assert.match(videoTitleError("")!, /название/i);
    assert.equal(videoTitleError("Лекция 1"), null);
  });
});

describe("модуль по умолчанию (default_module)", () => {
  const db = createSeed();
  it("первый нескрытый по порядку; только скрытые — первый из них; нет — null", () => {
    const algo = teacherModules(db, "T-001", "CS-2401", "algo");
    assert.equal(defaultModule(db, "T-001", "CS-2401", "algo")?.id, algo[0].id);
    const hiddenFirst: Pick<Database, "modules"> = {
      modules: db.modules.map((m) =>
        m.id === algo[0].id ? { ...m, hidden: true } : m,
      ),
    };
    assert.equal(
      defaultModule(hiddenFirst, "T-001", "CS-2401", "algo")?.id,
      algo[1].id,
    );
    const allHidden = {
      modules: db.modules.map((m) => ({ ...m, hidden: true })),
    };
    assert.equal(
      defaultModule(allHidden, "T-001", "CS-2401", "algo")?.id,
      algo[0].id,
    );
    assert.equal(defaultModule(db, "T-001", "IT-2205", "algo"), null);
  });
});

describe("подсказка к РК по контрольной точке (вариант B)", () => {
  const db = createSeed();
  const m1 = db.modules.find((m) =>
    m.title.startsWith("Модуль 1. Сортировки"),
  )!;
  const lab3 = db.assignments.find((a) => a.moduleId === m1.id)!;
  const after = new Date(Date.parse(lab3.deadline) + 60_000);

  it("проверенная — балл к 100; не сдана после срока — 0; ждёт проверки — не считается", () => {
    // ST-24014: проверено 94 из 100
    assert.deepEqual(
      checkpointScore(db, "ST-24014", "CS-2401", "algo", "РК1", after),
      { score: 94, counted: 1, total: 1 },
    );
    // ST-24003 не сдавал, срок прошёл — 0
    assert.deepEqual(
      checkpointScore(db, "ST-24003", "CS-2401", "algo", "РК1", after),
      { score: 0, counted: 1, total: 1 },
    );
    // ST-24002 сдал, на проверке — нечего подставлять
    assert.equal(
      checkpointScore(db, "ST-24002", "CS-2401", "algo", "РК1", after),
      null,
    );
    // До срока несданное не считается
    const before = new Date(Date.parse(lab3.deadline) - 60_000);
    assert.equal(
      checkpointScore(db, "ST-24003", "CS-2401", "algo", "РК1", before),
      null,
    );
  });

  it("макс. балл задания приводится к 100; скрытый модуль и другая точка — не считаются", () => {
    const scaled: Database = {
      ...db,
      assignments: db.assignments.map((a) =>
        a.id === lab3.id ? { ...a, maxScore: 20 } : a,
      ),
      submissions: db.submissions.map((s) =>
        s.assignmentId === lab3.id && s.studentId === "ST-24014"
          ? { ...s, grade: 15 }
          : s,
      ),
    };
    assert.equal(
      checkpointScore(scaled, "ST-24014", "CS-2401", "algo", "РК1", after)
        ?.score,
      75,
    );
    const hidden = {
      ...db,
      modules: db.modules.map((m) =>
        m.id === m1.id ? { ...m, hidden: true } : m,
      ),
    };
    assert.equal(
      checkpointScore(hidden, "ST-24014", "CS-2401", "algo", "РК1", after),
      null,
    );
    assert.equal(
      checkpointScore(db, "ST-24014", "CS-2401", "algo", "РК2", after),
      null,
    );
  });
});

describe("демо-API модулей (как RPC и триггеры базы)", async () => {
  const { createDataApi } = await import("../lib/data/api");
  const { createLocalStore } = await import("../lib/data/store");
  const fresh = () => {
    const store = createLocalStore();
    return { store, api: createDataApi(store) };
  };
  const input = {
    group: "CS-2401",
    subjectId: "algo",
    title: "Модуль 4. Хеш-таблицы",
    description: "",
    checkpoint: "РК2" as const,
  };

  it("модуль — только своей группе × дисциплине, новый — в конец", async () => {
    const { store, api } = fresh();
    const created = await api.createModule(input);
    const list = teacherModules(
      store.getSnapshot(),
      "T-001",
      "CS-2401",
      "algo",
    );
    assert.equal(list.at(-1)?.id, created.id);
    assert.equal(created.position, list.length);
    await assert.rejects(
      api.createModule({ ...input, subjectId: "db" }),
      /не ведёте/,
    );
    await assert.rejects(
      api.createModule({ ...input, title: " " }),
      /название/i,
    );
  });

  it("↑↓ меняет соседей местами; у краёв — ничего", async () => {
    const { store, api } = fresh();
    const ids = () =>
      teacherModules(store.getSnapshot(), "T-001", "CS-2401", "algo").map(
        (m) => m.id,
      );
    const [a, b, c] = ids();
    await api.moveModule(b, -1);
    assert.deepEqual(ids(), [b, a, c]);
    await api.moveModule(b, -1);
    assert.deepEqual(ids(), [b, a, c]);
    await api.moveModule(c, 1);
    assert.deepEqual(ids(), [b, a, c]);
  });

  it("копия в другую группу: скрыта, файлы — те же объекты, прошедший срок — вперёд", async () => {
    const { store, api } = fresh();
    const db0 = store.getSnapshot();
    const m1 = teacherModules(db0, "T-001", "CS-2401", "algo")[0];
    await assert.rejects(api.copyModule(m1.id, "CS-2401"), /другую группу/);
    await assert.rejects(api.copyModule(m1.id, "IT-2205"), /не ведёте/);
    const copy = await api.copyModule(m1.id, "SE-2402");
    const db = store.getSnapshot();
    assert.equal(copy.hidden, true);
    assert.equal(copy.group, "SE-2402");
    const src = db.materials.filter((m) => m.moduleId === m1.id);
    const dst = db.materials.filter((m) => m.moduleId === copy.id);
    assert.deepEqual(
      dst.map((m) => m.storagePath).sort(),
      src.map((m) => m.storagePath).sort(),
    );
    const tasks = db.assignments.filter((a) => a.moduleId === copy.id);
    assert.equal(
      tasks.length,
      db.assignments.filter((a) => a.moduleId === m1.id).length,
    );
    assert.ok(
      tasks.every(
        (a) => a.group === "SE-2402" && Date.parse(a.deadline) > Date.now(),
      ),
    );
    assert.equal(
      db.moduleVideos.filter((v) => v.moduleId === copy.id).length,
      db.moduleVideos.filter((v) => v.moduleId === m1.id).length,
    );
    // ТЗ копии — к заданию копии
    const tz = dst.filter((m) => m.assignmentId);
    assert.ok(tz.every((m) => tasks.some((a) => a.id === m.assignmentId)));
  });

  it("удаление модуля — с файлами, видео, заданиями и сдачами", async () => {
    const { store, api } = fresh();
    const m1 = teacherModules(
      store.getSnapshot(),
      "T-001",
      "CS-2401",
      "algo",
    )[0];
    const tasks = store
      .getSnapshot()
      .assignments.filter((a) => a.moduleId === m1.id)
      .map((a) => a.id);
    await api.deleteModule(m1.id);
    const db = store.getSnapshot();
    assert.ok(!db.modules.some((m) => m.id === m1.id));
    assert.ok(!db.materials.some((m) => m.moduleId === m1.id));
    assert.ok(!db.moduleVideos.some((v) => v.moduleId === m1.id));
    assert.ok(!db.submissions.some((s) => tasks.includes(s.assignmentId)));
  });

  it("видео — только ссылка YouTube; задание без модуля — в модуль по умолчанию", async () => {
    const { store, api } = fresh();
    const m1 = teacherModules(
      store.getSnapshot(),
      "T-001",
      "CS-2401",
      "algo",
    )[0];
    await assert.rejects(
      api.addModuleVideo(m1.id, { title: "x", url: "https://vimeo.com/1" }),
      /YouTube/,
    );
    const video = await api.addModuleVideo(m1.id, {
      title: "Разбор",
      url: "https://youtu.be/dQw4w9WgXcQ",
    });
    assert.equal(video.youtubeId, "dQw4w9WgXcQ");
    const task = await api.createAssignment({
      group: "CS-2401",
      subjectId: "algo",
      title: "Без модуля",
      description: "",
      deadline: new Date(Date.now() + 86_400_000).toISOString(),
      maxScore: 10,
    });
    assert.equal(task.moduleId, m1.id);
  });
});

describe("«Как видит студент» — данные предпросмотра", () => {
  it("скрытые модули — «Черновик», задания — как у несдавшего, вопросов тестов нет", () => {
    const db = createSeed();
    const m = db.modules.find((x) => x.teacherId && db.assignments.some((a) => a.moduleId === x.id))!;
    db.modules = db.modules.map((x) => (x.id === m.id ? { ...x, hidden: true } : x));
    db.tests = [
      ...db.tests,
      {
        id: "t-draft",
        title: "Черновой тест",
        subjectId: m.subjectId,
        group: m.group,
        teacherId: m.teacherId,
        timeLimit: 15,
        status: "Черновик",
        kind: "Обычный",
        startedAt: "2026-11-27T10:00:00.000Z",
      },
    ];
    db.testQuestions = [
      ...db.testQuestions,
      { id: "q1", testId: "t-draft", position: 1, text: "Секретный вопрос", options: ["A", "B"] },
    ];
    const data = modulePreview(db, m.teacherId, m.group, m.subjectId);
    const item = data.modules.find((x) => x.module.id === m.id)!;
    assert.equal(item.draft, true);
    assert.ok(item.assignments.length > 0);
    for (const a of item.assignments) {
      assert.equal(a.status, "Не сдано");
      assert.equal(a.answer, "");
      assert.equal(a.file, undefined);
    }
    const t = data.tests.find((x) => x.test.id === "t-draft")!;
    assert.equal(t.draft, true);
    assert.equal(t.test.questions.length, 1);
    assert.ok(!JSON.stringify(data).includes("Секретный вопрос"));
  });
});
