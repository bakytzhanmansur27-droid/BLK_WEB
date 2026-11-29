/**
 * Кураторская группа из браузера (миграция 20261201120000_curator_group):
 * пары, ведомость и посещаемость группы, контакты, справки, выгрузка в
 * журнал. Мимо DataApi — снимок преподавателя этих строк не содержит. Права
 * проверяет база (RLS «curator: …», curator_review_certificate,
 * log_curator_export). Демо (без Supabase): всё уже в снимке, контакты —
 * localStorage, справок нет.
 */
import { DataError } from "@/lib/data/api";
import {
  mapAttendance,
  mapGrade,
  mapLesson,
  type AttendanceRow,
  type GradeRow,
  type LessonRow,
} from "@/lib/data/supabase-map";
import { SchemaPendingError, toDataError } from "@/lib/data/supabase";
import { readAllPages } from "@/lib/data/pagination";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  CERTIFICATE_COLUMNS,
  mapCertificate,
  type CertificateRecord,
  type CertificateRow,
} from "@/lib/certificates/list";
import type { Database } from "@/lib/data";
import { tr } from "@/lib/i18n";
import { contactErrors, type GroupData, type StudentContact } from "./data";

export type CuratorCertificate = CertificateRecord & {
  /** Подтверждена куратором (ISO); null — ждёт подтверждения */
  curatorConfirmedAt: string | null;
};

const client = () => createClient();

/** Ошибка базы → DataError; тексты функций и триггеров — как есть (по-русски). */
function dataError(e: unknown): DataError {
  const { message = "", code = "" } =
    (e as { message?: string; code?: string } | null) ?? {};
  if (code === "PGRST202" || code === "42883") return new SchemaPendingError();
  if (/[а-яё]/i.test(message) && !/row-level security/i.test(message))
    return new DataError(message);
  return toDataError(e);
}

async function run<T>(query: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw dataError(error);
  return data as T;
}

// Пакеты по 200 id: длинный список в адресе запроса упирается в предел URL
function chunks<T>(xs: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

async function readIn<R>(
  table: string,
  columns: string,
  column: string,
  ids: string[],
  order: string[],
): Promise<R[]> {
  const parts = await Promise.all(
    chunks(ids).map((part) =>
      readAllPages<R>((from, to) => {
        let q = client().from(table).select(columns).in(column, part);
        for (const o of order) q = q.order(o);
        return q.range(from, to) as unknown as PromiseLike<{ data: R[] | null; error: unknown }>;
      }).catch((e: unknown) => {
        throw dataError(e);
      }),
    ),
  );
  return parts.flat();
}

// ─── Демо ───────────────────────────────────────────────────────────────────

export const CURATOR_DEMO_KEY = "blk-curator-demo";

function demoContacts(): Record<string, { phone: string; email: string }> {
  try {
    return JSON.parse(localStorage.getItem(CURATOR_DEMO_KEY) ?? "{}");
  } catch {
    return {};
  }
}

// ─── API ────────────────────────────────────────────────────────────────────

export const curatorApi = {
  /** Пары группы, ведомость и посещаемость её студентов. */
  async groupData(db: Database, groupId: string, studentIds: string[]): Promise<GroupData> {
    if (!isSupabaseConfigured)
      return {
        lessons: db.lessons.filter((l) => l.group === groupId),
        grades: db.grades.filter((g) => studentIds.includes(g.studentId)),
        attendance: db.attendance.filter((r) => studentIds.includes(r.studentId)),
      };
    const [lessons, grades, attendance] = await Promise.all([
      run<LessonRow[]>(
        client()
          .from("lessons")
          .select("id, day, slot, group_id, subject_id, teacher_id, room_id, type")
          .eq("group_id", groupId)
          .order("day")
          .order("slot")
          .limit(1000),
      ),
      studentIds.length
        ? readIn<GradeRow>(
            "grades",
            "student_id, subject_id, academic_year, semester, rk1, rk2, exam, updated_at",
            "student_id",
            studentIds,
            ["student_id", "subject_id", "academic_year", "semester"],
          )
        : [],
      studentIds.length
        ? readIn<AttendanceRow>(
            "attendance",
            "lesson_id, date, student_id, present, status, method, score, marked_at",
            "student_id",
            studentIds,
            ["date", "lesson_id", "student_id"],
          )
        : [],
    ]);
    return {
      lessons: lessons.map(mapLesson),
      grades: grades.map(mapGrade),
      attendance: attendance.map(mapAttendance),
    };
  },

  /** Контакты студентов группы (телефон и контактный email). */
  async contacts(studentIds: string[]): Promise<StudentContact[]> {
    if (!isSupabaseConfigured) {
      const all = demoContacts();
      return studentIds.flatMap((id) => (all[id] ? [{ studentId: id, ...all[id] }] : []));
    }
    if (!studentIds.length) return [];
    const rows = await readIn<{ student_id: string; phone: string | null; email: string | null }>(
      "student_contacts",
      "student_id, phone, email",
      "student_id",
      studentIds,
      ["student_id"],
    );
    return rows.map((r) => ({ studentId: r.student_id, phone: r.phone ?? "", email: r.email ?? "" }));
  },

  /** Сохранить контакты: оба поля пусты — удалить строку. */
  async saveContact(studentId: string, phone: string, email: string): Promise<StudentContact> {
    const p = phone.trim();
    const e = email.trim().toLowerCase();
    const errors = contactErrors(p, e);
    if (errors.phone) throw new DataError(tr("teacher.curator.phone_invalid"));
    if (errors.email) throw new DataError(tr("teacher.curator.email_invalid"));
    if (!isSupabaseConfigured) {
      const all = demoContacts();
      if (!p && !e) delete all[studentId];
      else all[studentId] = { phone: p, email: e };
      localStorage.setItem(CURATOR_DEMO_KEY, JSON.stringify(all));
      return { studentId, phone: p, email: e };
    }
    if (!p && !e) {
      await run(client().from("student_contacts").delete().eq("student_id", studentId).select("student_id"));
      return { studentId, phone: "", email: "" };
    }
    const rows = await run<{ student_id: string }[]>(
      client()
        .from("student_contacts")
        .upsert(
          { student_id: studentId, phone: p || null, email: e || null },
          { onConflict: "institution_id,student_id" },
        )
        .select("student_id"),
    );
    if (!rows.length) throw new DataError(tr("errors.supabase.nedostatochno_prav_dlya_etogo_deystviya"));
    return { studentId, phone: p, email: e };
  },

  /** Справки студентов группы (RLS — только своей), новые сверху. */
  async certificates(studentIds: string[]): Promise<CuratorCertificate[]> {
    if (!isSupabaseConfigured || !studentIds.length) return [];
    const rows = await readIn<CertificateRow & { curator_confirmed_at: string | null }>(
      "certificates",
      `${CERTIFICATE_COLUMNS}, curator_confirmed_at`,
      "student_id",
      studentIds,
      ["issued_at"],
    );
    return rows
      .map((r) => ({ ...mapCertificate(r), curatorConfirmedAt: r.curator_confirmed_at }))
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  },

  /** Подтвердить или отклонить (аннулировать с причиной) справку. */
  async reviewCertificate(id: string, confirm: boolean, reason = ""): Promise<void> {
    if (!isSupabaseConfigured) throw new DataError(tr("teacher.curator.demo_unavailable"));
    if (!confirm) {
      const r = reason.trim();
      if (r.length < 3 || r.length > 500) throw new DataError(tr("teacher.curator.reason_length"));
    }
    await run(
      client().rpc("curator_review_certificate", {
        p_id: id,
        p_confirm: confirm,
        p_reason: confirm ? null : reason.trim(),
      }),
    );
  },

  /** Выгрузка группы в Excel — строка в журнале (EXPORT curator_group). */
  async logExport(groupId: string, count: number): Promise<void> {
    if (!isSupabaseConfigured) return;
    await run(client().rpc("log_curator_export", { p_group: groupId, p_count: count }));
  },
};

export const isSchemaPending = (e: unknown) => e instanceof SchemaPendingError;
