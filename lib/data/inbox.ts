/**
 * Центр уведомлений: личная лента (таблица inbox).
 *
 * В Supabase строки создают только триггеры и RPC базы (миграция
 * 20261020120000_notifications), клиент их читает и отмечает прочитанными.
 * В демо-режиме (localStorage) то же делает demoInbox(): сравнивает базу до и
 * после записи и повторяет правила триггеров — тексты, ключи повтора, настройки.
 * Аккаунты в демо есть только у демо-пользователей (session.ts), поэтому
 * уведомления — только им.
 */
import { attendanceStatus } from "./attendance";
import { almatyDate, APP_TIME_ZONE, formatClock, sameTerm } from "./calendar";
import { GRADE_PARTS, GRADE_PART_LABEL, gradeFinal } from "./grading";
import type { AppSettings, NotifyKind } from "./profile";
import type {
  AttendanceRecord,
  Database,
  InboxItem,
  InboxKind,
  InboxTarget,
  Notification,
} from "./types";
import { tr, intlLocale } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Сколько последних уведомлений держим в снимке (в базе — 90 дней). */
export const INBOX_LIMIT = 200;

/** Тип уведомления → переключатель в настройках (null — не выключается). */
export const NOTIFY_SETTING_OF: Record<InboxKind, NotifyKind | null> = {
  grade: "grades",
  lesson_score: "lessonScores",
  assignment_new: "assignments",
  submission_reviewed: "assignments",
  test_published: "tests",
  test_review: "tests",
  absent: "attendance",
  deadline: "deadlines",
  submission_new: "submissions",
  announcement: null,
  support: null,
  // Оплата обучения: решения по чекам и напоминания — не выключаются
  payment: null,
  payment_due: null,
  payment_review: null,
};

/**
 * Раскрывается прямо в ленте (без перехода в раздел): объявления и ответы
 * поддержки — весь текст в самом уведомлении.
 */
export const opensInPlace = (kind: InboxKind) =>
  kind === "announcement" || kind === "support";

/** Чья лента в демо-режиме. */
export const studentOwner = (id: string) => `student:${id}`;
export const teacherOwner = (id: string) => `teacher:${id}`;

/** Своя лента: в Supabase — всё, что отдал RLS, в демо — по owner. */
export function ownInbox(
  inbox: InboxItem[],
  owner: string | null,
): InboxItem[] {
  return inbox.filter((i) => !i.owner || i.owner === owner);
}

export const unreadCount = (items: InboxItem[]) =>
  items.filter((i) => !i.readAt).length;

/** «12.10, 23:59» по времени вуза — как notify_when() в базе. */
export function notifyWhen(iso: string) {
  const date = new Date(iso).toLocaleDateString(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    timeZone: APP_TIME_ZONE,
  });
  return `${date}, ${formatClock(iso)}`;
}

/** Через сколько дней после даты пары журнал больше не уведомляет. */
const ATTENDANCE_NOTIFY_DAYS = 14;
const DAY_MS = 86_400_000;

type Draft = {
  owner: string;
  kind: InboxKind;
  title: string;
  body: string;
  target: InboxTarget;
  ref: InboxItem["ref"];
  key: string | null;
  mode: "once" | "merge";
  notificationId?: string;
  at?: string;
};

/** Лента с правилами notify()/unnotify() из базы. */
class Feed {
  items: InboxItem[];
  constructor(
    items: InboxItem[],
    private settings: AppSettings,
    private now: string,
  ) {
    this.items = items;
  }

  notify(d: Draft) {
    const setting = NOTIFY_SETTING_OF[d.kind];
    if (setting && !this.settings.notify[setting]) return;
    const same = (i: InboxItem) => i.owner === d.owner && i.key === d.key;
    if (d.key !== null && d.mode === "merge") {
      const unread = this.items.find((i) => same(i) && !i.readAt);
      if (unread) {
        this.items = [
          {
            ...unread,
            title: d.title,
            body: d.body,
            ref: d.ref,
            createdAt: this.now,
          },
          ...this.items.filter((i) => i !== unread),
        ];
        return;
      }
    } else if (d.key !== null && this.items.some(same)) {
      return;
    }
    this.items = [
      {
        id: crypto.randomUUID(),
        kind: d.kind,
        title: d.title.trim().slice(0, 160),
        body: d.body.trim().slice(0, 600),
        target: d.target,
        ref: d.ref,
        key: d.key,
        notificationId: d.notificationId ?? null,
        createdAt: d.at ?? this.now,
        readAt: null,
        owner: d.owner,
      },
      ...this.items,
    ];
  }

  unnotify(owner: string, key: string, unreadOnly = true) {
    this.items = this.items.filter(
      (i) =>
        !(i.owner === owner && i.key === key && (!unreadOnly || !i.readAt)),
    );
  }

  drop(match: (i: InboxItem) => boolean) {
    this.items = this.items.filter((i) => !match(i));
  }
}

const subjectName = (db: Database, id: string) =>
  db.subjects.find((s) => s.id === id)?.name ?? id;

const attendanceKey = (r: AttendanceRecord) =>
  `${r.lessonId}|${r.date}|${r.studentId}`;

/** Объявление → кому из демо-пользователей (как notifications_fanout()). */
function fanout(
  n: Pick<Notification, "recipient">,
  studentGroup: string | null,
): ("student" | "teacher")[] {
  const out: ("student" | "teacher")[] = [];
  if (
    studentGroup &&
    (n.recipient === "students" ||
      n.recipient === "everyone" ||
      n.recipient === `group:${studentGroup}`)
  )
    out.push("student");
  if (n.recipient === "teachers" || n.recipient === "everyone")
    out.push("teacher");
  return out;
}

function announcement(
  feed: Feed,
  n: Notification,
  owner: string,
  readAt: string | null = null,
) {
  feed.notify({
    owner,
    kind: "announcement",
    title: n.title,
    body: n.message,
    target: "announcement",
    ref: { level: n.type },
    key: null,
    mode: "once",
    notificationId: n.id,
    at: n.createdAt,
  });
  if (readAt) feed.items[0] = { ...feed.items[0], readAt };
}

/** Демо-лента в seed: объявления из истории рассылок (прочитаны, кроме двух свежих). */
export function seedInbox(
  db: Omit<Database, "inbox">,
  studentId: string,
  teacherId: string,
): InboxItem[] {
  const group = db.students.find((s) => s.id === studentId)?.group ?? null;
  const feed = new Feed([], { notify: {} } as AppSettings, "");
  const fresh = new Map<string, number>();
  for (const n of [...db.notifications].reverse())
    for (const who of fanout(n, group)) {
      const owner =
        who === "student" ? studentOwner(studentId) : teacherOwner(teacherId);
      fresh.set(owner, (fresh.get(owner) ?? 0) + 1);
      announcement(feed, n, owner, n.createdAt);
    }
  // Две последние у каждого — непрочитанные
  for (const owner of fresh.keys())
    feed.items
      .filter((i) => i.owner === owner)
      .slice(0, 2)
      .forEach((i) => (i.readAt = null));
  return feed.items;
}

/**
 * Демо-режим: изменения базы → уведомления демо-студенту и демо-преподавателю
 * (те же правила, что у триггеров *_notify и notify_deadlines() в базе).
 */
export function demoInbox(
  before: Database,
  after: Database,
  opts: {
    settings: AppSettings;
    now: Date;
    studentId: string;
    teacherId: string;
  },
): InboxItem[] {
  const { studentId, teacherId } = opts;
  const nowIso = opts.now.toISOString();
  const feed = new Feed(after.inbox, opts.settings, nowIso);
  const student = after.students.find(
    (s) => s.id === studentId && s.status === "Активен" && !s.archivedAt,
  );
  const me = studentOwner(studentId);
  const teacher = teacherOwner(teacherId);

  // Объявления
  const known = new Set(before.notifications.map((n) => n.id));
  for (const n of after.notifications.filter((x) => !known.has(x.id)).reverse())
    for (const who of fanout(n, student?.group ?? null))
      announcement(
        feed,
        { ...n, createdAt: nowIso },
        who === "student" ? me : teacher,
      );

  if (student) {
    // Ведомость: РК1 / РК2 / экзамен — одно непрочитанное на точку
    for (const g of after.grades.filter((x) => x.studentId === studentId)) {
      const was = before.grades.find(
        (x) =>
          x.studentId === studentId &&
          x.subjectId === g.subjectId &&
          sameTerm(x, g),
      );
      for (const part of GRADE_PARTS) {
        const value = g[part];
        if (value === (was?.[part] ?? null)) continue;
        // = grades_notify: дисциплина × учебный год × семестр × точка
        const key = `grade:${g.subjectId}:${g.year}:${g.semester}:${part}`;
        if (value === null) {
          feed.unnotify(me, key);
          continue;
        }
        const final = gradeFinal(g);
        feed.notify({
          owner: me,
          kind: "grade",
          title: tr("errors.inbox.novaya_ocenka", { subjectName: subjectName(after, g.subjectId) }),
          body: `${GRADE_PART_LABEL[part]} — ${value}${final === null ? "" : tr("errors.inbox.itog", { final })}`,
          target: "grades",
          ref: { subjectId: g.subjectId },
          key,
          mode: "merge",
        });
      }
    }

    // Журнал: балл за занятие и отсутствие (одно на пару)
    const oldRows = new Map(
      before.attendance.map((r) => [attendanceKey(r), r]),
    );
    const today = almatyDate(nowIso);
    for (const r of after.attendance) {
      if (r.studentId !== studentId) continue;
      if (
        Date.parse(today) - Date.parse(r.date) >
        ATTENDANCE_NOTIFY_DAYS * DAY_MS
      )
        continue;
      const was = oldRows.get(attendanceKey(r));
      if (was === r) continue;
      const lesson = after.lessons.find((l) => l.id === r.lessonId);
      if (!lesson) continue;
      const subject = subjectName(after, lesson.subjectId);
      const when = tr("errors.inbox.ya_para", { slice: r.date.slice(8, 10), slice2: r.date.slice(5, 7), value: lesson.slot + 1 });
      const ref = {
        subjectId: lesson.subjectId,
        lessonId: r.lessonId,
        date: r.date,
      };
      const scoreKey = `score:${r.lessonId}:${r.date}`;
      const absentKey = `absent:${r.lessonId}:${r.date}`;
      if (r.score !== was?.score) {
        if (r.score === undefined) feed.unnotify(me, scoreKey);
        else
          feed.notify({
            owner: me,
            kind: "lesson_score",
            title: tr("errors.inbox.ocenka_za_zanyatie", { subject }),
            body: tr("errors.inbox.ballov", { score: r.score, when }),
            target: "grades",
            ref,
            key: scoreKey,
            mode: "merge",
          });
      }
      const status = attendanceStatus(r);
      const wasStatus = was ? attendanceStatus(was) : null;
      if (status === "absent" && wasStatus !== "absent")
        feed.notify({
          owner: me,
          kind: "absent",
          title: tr("errors.inbox.otmecheno_otsutstvie"),
          body: `${subject} · ${when}`,
          target: "attendance",
          ref,
          key: absentKey,
          mode: "merge",
        });
      else if (wasStatus === "absent" && status !== "absent")
        feed.unnotify(me, absentKey, false);
    }

    // Новые задания группы; скрытый модуль — без уведомления, открыли —
    // задания со сроком впереди (как modules_visibility_notify)
    const oldAssignments = new Set(before.assignments.map((a) => a.id));
    const wasHidden = hiddenModules(before);
    const hidden = hiddenModules(after);
    for (const a of after.assignments) {
      if (a.group !== student.group || hidden.has(a.moduleId)) continue;
      const opened =
        wasHidden.has(a.moduleId) &&
        Date.parse(a.deadline) > opts.now.getTime();
      if (oldAssignments.has(a.id) && !opened) continue;
      feed.notify({
        owner: me,
        kind: "assignment_new",
        title: tr("errors.inbox.novoe_zadanie", { subjectName: subjectName(after, a.subjectId) }),
        body: tr("errors.inbox.sdat_do", { title: a.title, notifyWhen: notifyWhen(a.deadline) }),
        target: "assignments",
        ref: { assignmentId: a.id, subjectId: a.subjectId },
        key: `assignment:${a.id}`,
        mode: "once",
      });
    }

    // Проверка своих работ
    for (const s of after.submissions) {
      if (s.studentId !== studentId || !s.reviewedAt) continue;
      const was = before.submissions.find((x) => x.id === s.id);
      if (was?.reviewedAt === s.reviewedAt || s.status === "На проверке")
        continue;
      const a = after.assignments.find((x) => x.id === s.assignmentId);
      if (!a) continue;
      const graded = s.status === "Проверено";
      feed.notify({
        owner: me,
        kind: "submission_reviewed",
        title: `${valueLabel(graded ? tr("errors.inbox.rabota_proverena") : tr("errors.inbox.rabota_na_dorabotke"))}: ${subjectName(after, a.subjectId)}`,
        body: `${a.title} · ${graded ? tr("errors.selectors.iz_2", { grade: s.grade, maxScore: a.maxScore }) : s.feedback.slice(0, 200)}`,
        target: "assignments",
        ref: { assignmentId: a.id, subjectId: a.subjectId },
        key: `review:${s.id}`,
        mode: "merge",
      });
    }

    // Тесты: опубликован (группе), завершён (разбор — тем, кто сдавал)
    for (const t of after.tests) {
      const was = before.tests.find((x) => x.id === t.id);
      const ref = { testId: t.id, subjectId: t.subjectId };
      const subject = subjectName(after, t.subjectId);
      if (
        t.status === "Активен" &&
        was?.status !== "Активен" &&
        t.group === student.group
      )
        feed.notify({
          owner: me,
          kind: "test_published",
          title: tr("errors.inbox.novyy_test", { subject }),
          body: tr("errors.inbox.min", { title: t.title, timeLimit: t.timeLimit }),
          target: "test",
          ref,
          key: `test:${t.id}`,
          mode: "once",
        });
      if (
        t.status === "Завершен" &&
        was &&
        was.status !== "Завершен" &&
        after.testResults.some(
          (r) => r.testId === t.id && r.studentId === studentId,
        )
      )
        feed.notify({
          owner: me,
          kind: "test_review",
          title: tr("errors.inbox.razbor_testa_otkryt"),
          body: `${t.title} · ${subject}`,
          target: "test-review",
          ref,
          key: `test-review:${t.id}`,
          mode: "once",
        });
    }
  }

  // Преподавателю: новые сдачи и пересдачи по его заданиям
  for (const s of after.submissions) {
    if (s.status !== "На проверке") continue;
    const was = before.submissions.find((x) => x.id === s.id);
    if (was && was.submittedAt === s.submittedAt) continue;
    const a = after.assignments.find((x) => x.id === s.assignmentId);
    if (!a || a.teacherId !== teacherId) continue;
    const waiting = after.submissions.filter(
      (x) => x.assignmentId === a.id && x.status === "На проверке",
    ).length;
    const name =
      after.students.find((x) => x.id === s.studentId)?.name ?? s.studentId;
    feed.notify({
      owner: teacher,
      kind: "submission_new",
      title: tr("errors.inbox.novye_raboty", { title: a.title }),
      body:
        waiting > 1
          ? tr("errors.inbox.zhdut_proverki_poslednyaya", { waiting, name })
          : `${name} · ${a.group}`,
      target: "review",
      ref: { assignmentId: a.id, subjectId: a.subjectId },
      key: `submissions:${a.id}`,
      mode: "merge",
    });
  }

  // Скрытый модуль — «Новое задание» и напоминания по его заданиям убираются
  const hidden = hiddenModules(after);
  const hiddenAssignments = new Set(
    after.assignments.filter((a) => hidden.has(a.moduleId)).map((a) => a.id),
  );
  feed.drop(
    (i) =>
      (i.kind === "assignment_new" || i.kind === "deadline") &&
      !!i.ref.assignmentId &&
      hiddenAssignments.has(i.ref.assignmentId),
  );

  // Удалённые задания и тесты — их уведомления тоже
  const assignmentIds = new Set(after.assignments.map((a) => a.id));
  const testIds = new Set(after.tests.map((t) => t.id));
  feed.drop(
    (i) =>
      (!!i.ref.assignmentId && !assignmentIds.has(i.ref.assignmentId)) ||
      (!!i.ref.testId && !testIds.has(i.ref.testId)),
  );

  if (student) demoDeadlines(feed, after, studentId, student.group, opts.now);
  return feed.items.slice(0, INBOX_LIMIT);
}

/** Скрытые модули снимка. */
const hiddenModules = (db: Database) =>
  new Set(db.modules.filter((m) => m.hidden).map((m) => m.id));

/** Как notify_deadlines(): срок — в ближайшие 24 часа, работа не сдана. */
function demoDeadlines(
  feed: Feed,
  db: Database,
  studentId: string,
  group: string,
  now: Date,
) {
  const owner = studentOwner(studentId);
  const hidden = hiddenModules(db);
  for (const a of db.assignments) {
    const left = Date.parse(a.deadline) - now.getTime();
    if (a.group !== group || left <= 0 || left > DAY_MS) continue;
    if (hidden.has(a.moduleId)) continue;
    const sub = db.submissions.find(
      (s) => s.assignmentId === a.id && s.studentId === studentId,
    );
    if (sub && sub.status !== "На доработке") continue;
    feed.notify({
      owner,
      kind: "deadline",
      title: tr("errors.inbox.sdat_do_2", { notifyWhen: notifyWhen(a.deadline), subjectName: subjectName(db, a.subjectId) }),
      body: tr("errors.inbox.rabota_esche_ne_sdana", { title: a.title }),
      target: "assignments",
      ref: { assignmentId: a.id, subjectId: a.subjectId },
      key: `deadline:${a.id}`,
      mode: "once",
    });
  }
}

/**
 * Заголовок из базы на языке пользователя: триггеры пишут по-русски («Новая
 * оценка: Алгоритмы»), меняется только постоянная часть.
 */
export function inboxTitle(title: string) {
  const split = title.indexOf(": ");
  if (split < 0) return valueLabel(title);
  return `${valueLabel(title.slice(0, split))}${title.slice(split)}`;
}
