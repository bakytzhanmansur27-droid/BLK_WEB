/**
 * Сид нагрузки в любой приёмник (sinks.ts): справочники → аккаунты → активность.
 * Аккаунты — до оценок и посещаемости: триггеры (grades_notify,
 * attendance_notify, assignments_notify, tests_notify) создают привязанным
 * студентам уведомления, как в жизни, — лента inbox в S1 не пустая.
 * Аккаунты выдаются целыми группами (QR-волна и тест — по группам).
 */
import { randomBytes } from "node:crypto";
import type { Sink } from "./sinks";
import { buildSynthetic, GROUP_SIZE, LOAD_INSTITUTION } from "./synthetic";

export type LoadAccount = {
  uid: string;
  email: string;
  /** students.id / teachers.id */
  id: string;
  group?: string;
};

/** Что знает о засеянных данных остальная часть нагрузки (.state/accounts.json). */
export type LoadAccounts = {
  institutionId: string;
  scale: number;
  createdAt: string;
  password: string;
  students: LoadAccount[];
  teachers: LoadAccount[];
  /** Преподаватель → его группа × дисциплина (S4) */
  teaching: { teacher: string; group: string; subject: string }[];
  groups: string[];
  counts: Record<string, number>;
};

export type SeedOptions = {
  students: number;
  /** Сколько студентов получат аккаунты (целыми группами) */
  accounts: number;
  weeks?: number;
  now?: Date;
  log?: (line: string) => void;
  /** Параллельность создания аккаунтов (admin API) */
  parallel?: number;
};

export async function seedLoad(
  sink: Sink,
  opts: SeedOptions,
): Promise<LoadAccounts> {
  const log = opts.log ?? (() => {});
  const data = buildSynthetic({
    students: opts.students,
    weeks: opts.weeks,
    now: opts.now,
  });
  log(
    `Синтетика: ${Object.entries(data.counts)
      .map(([t, n]) => `${t} ${n}`)
      .join(", ")}`,
  );

  for (const t of data.directory) {
    log(`→ ${t.table} (${t.rows.length})`);
    await sink.insert(t);
  }

  // Аккаунты: студенты целыми группами + все преподаватели
  const groupsWithAccounts = Math.ceil(
    Math.min(opts.accounts, opts.students) / GROUP_SIZE,
  );
  const chosen = new Set(data.groups.slice(0, groupsWithAccounts));
  const password = `Load-${randomBytes(12).toString("base64url")}`;
  const people = [
    ...data.students
      .filter((s) => chosen.has(s.group))
      .map((s) => ({ ...s, kind: "student" as const })),
    ...data.teachers.map((t) => ({
      ...t,
      group: undefined,
      kind: "teacher" as const,
    })),
  ];
  log(`→ аккаунты (${people.length})`);
  const made: (LoadAccount & { kind: "student" | "teacher" })[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: opts.parallel ?? 8 }, async () => {
      while (next < people.length) {
        const p = people[next++];
        const uid = await sink.createUser(p.email, password);
        made.push({
          uid,
          email: p.email,
          id: p.id,
          group: p.group,
          kind: p.kind,
        });
        if (made.length % 200 === 0)
          log(`  аккаунтов: ${made.length}/${people.length}`);
      }
    }),
  );

  for (const t of data.activity) {
    log(`→ ${t.table} (${t.rows.length})`);
    await sink.insert(t);
  }

  const curriculum = data.directory.find((t) => t.table === "curriculum")!.rows;
  const byOrder = <T extends { id: string }>(list: T[]) =>
    list.sort((a, b) => a.id.localeCompare(b.id));
  return {
    institutionId: LOAD_INSTITUTION,
    scale: opts.students,
    createdAt: new Date().toISOString(),
    password,
    students: byOrder(
      made
        .filter((m) => m.kind === "student")
        .map((m) => ({ uid: m.uid, email: m.email, id: m.id, group: m.group })),
    ),
    teachers: byOrder(
      made
        .filter((m) => m.kind === "teacher")
        .map((m) => ({ uid: m.uid, email: m.email, id: m.id })),
    ),
    teaching: curriculum.map((c) => ({
      teacher: c.teacher_id as string,
      group: c.group_id as string,
      subject: c.subject_id as string,
    })),
    groups: data.groups,
    counts: data.counts,
  };
}
