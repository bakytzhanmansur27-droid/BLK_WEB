import "server-only";

import { institution, setActiveInstitution } from "@/lib/data/institution";
import { mapDatabase, type Rows } from "@/lib/data/supabase-map";
import { SNAPSHOT_KEYS, type SnapshotKey } from "@/lib/data/snapshot-prefetch";
import { logError } from "@/lib/supabase/errors";
import type { requireRole } from "@/lib/supabase/route-auth";
import {
  studentPlatformContext,
  teacherPlatformContext,
} from "./platform-context";

type Supabase = Extract<
  Awaited<ReturnType<typeof requireRole>>,
  { ok: true }
>["supabase"];

/**
 * Таблицы, которые не нужны контексту Blink или не должны в него попасть:
 * вопросы и ключи тестов, личные данные (ИИН, телефоны, основа обучения),
 * журнал, лента, объявления, заявки. RLS их студенту и так не отдаёт —
 * не просим вовсе.
 */
const SKIP: SnapshotKey[] = [
  "testQuestions",
  "testKeys",
  "studentPrivate",
  "teacherPrivate",
  "studentFunding",
  "audit",
  "inbox",
  "notifications",
  "deanRequests",
  "materials",
  "moduleVideos",
  "curriculum",
  "departments",
];
const KEYS = SNAPSHOT_KEYS.filter((k) => !SKIP.includes(k));

/**
 * Данные платформы для Blink — buildStudentContext / buildTeacherContext:
 * снимок кабинета (RPC cabinet_snapshot) под сессией самого пользователя —
 * RLS отдаёт только его данные, — затем platform-context.ts. Один раз на
 * запрос. null — данных нет (запись не привязана, сбой, функции в базе
 * нет): Blink отвечает без них.
 */
export async function buildPlatformContext(
  supabase: Supabase,
  role: "student" | "teacher",
  profileId: string,
  now = new Date(),
): Promise<string | null> {
  try {
    const [snapshot, person] = await Promise.all([
      supabase.rpc("cabinet_snapshot", { p_keys: KEYS }),
      supabase
        .from(role === "student" ? "students" : "teachers")
        .select("id")
        .eq("profile_id", profileId)
        .maybeSingle(),
    ]);
    if (snapshot.error || person.error) {
      logError("blink: platform context", snapshot.error ?? person.error);
      return null;
    }
    const id = (person.data as { id?: string } | null)?.id;
    if (!id) return null;
    const data = (snapshot.data ?? {}) as Partial<Rows>;
    const rows = Object.fromEntries(
      SNAPSHOT_KEYS.map((k) => [k, (data as Record<string, unknown>)[k] ?? []]),
    ) as unknown as Rows;
    const db = mapDatabase(rows);
    // Звонки и шкала учреждения — для slots() и оценок. Настройки — общие на
    // процесс: ставим и возвращаем синхронно, без await между ними
    const before = institution();
    setActiveInstitution(db.institution);
    try {
      return role === "student"
        ? studentPlatformContext(db, id, now)
        : teacherPlatformContext(db, id, now);
    } finally {
      setActiveInstitution(before);
    }
  } catch (e) {
    logError("blink: platform context", e);
    return null;
  }
}
