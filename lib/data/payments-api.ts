/**
 * Оплата обучения из браузера: план и график (админ), чеки (студент
 * загружает, админ проверяет). Мимо снимка базы (DataApi, cabinet_snapshot):
 * кабинеты читают оплату отдельными запросами по требованию.
 *
 * Supabase — права проверяет база (RLS, миграция
 * 20261112120000_tuition_payments): студент видит только своё, админ — своё
 * учреждение. Чек: файл — в свою папку бакета payment-receipts, строку
 * вставляет сервер (POST /api/payments) после проверки содержимого файла.
 *
 * Без Supabase — демо в localStorage (DEMO_KEY): те же правила в памяти
 * браузера, планы студентов на платной основе из демо-данных.
 */
import { DataError } from "./api";
import { academicYear, almatyDate } from "./calendar";
import { compareGroupCodes } from "./groups";
import {
  pageOf,
  PAGE_SIZE_DEFAULT,
  readAllPages,
  type Page,
} from "./pagination";
import {
  almatyToday,
  countedAmount,
  isOwnReceiptPath,
  monthlyDates,
  PAYMENT_DAILY_MAX,
  PAYMENT_DETAILS_MAX,
  PAYMENT_PENDING_MAX,
  RECEIPT_MAX_BYTES,
  RECEIPT_SIZE_ERROR,
  RECEIPT_TYPE_ERROR,
  RECEIPT_URL_TTL_SEC,
  receiptDownloadName,
  receiptInputErrors,
  receiptPath,
  receiptTypeOf,
  reasonError,
  splitEvenly,
  tuitionPlanErrors,
  tuitionSummary,
  type PaymentRecord,
  type PaymentStatus,
  type ReceiptType,
  type ScheduleItem,
  type TuitionImportRow,
  type TuitionPlan,
  type TuitionPlanInput,
} from "./payments";
import {
  listUrl,
  mapPayment,
  mapPlan,
  matchesStudent,
  PAYMENT_COLUMNS,
  PLAN_COLUMNS,
  type PaymentRow,
  type PlanListFilter,
  type PlanListRow,
  type PlanRow,
  type ReceiptListFilter,
  type ReceiptListRow,
  type TuitionTotals,
} from "./payments-list";
import { SchemaPendingError, toDataError } from "./supabase";
import { createClient } from "@/lib/supabase/client";
import {
  isSupabaseConfigured,
  SUPABASE_PUBLISHABLE_KEY,
} from "@/lib/supabase/env";
import { tr } from "@/lib/i18n";

export type ApplyResult = {
  applied: number;
  replaced: number;
  skipped: number;
  students: number;
};

export type ImportResult = {
  added: number;
  updated: number;
  failed: { row: number; message: string }[];
};

export type ReceiptSubmit = {
  planId: string;
  amount: number;
  paidOn: string;
  file: File;
};

export type PaymentJournalEntry = {
  id: string;
  action: string;
  table: "payments" | "tuition_plans";
  recordId: string | null;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  createdAt: string;
  actorId: string | null;
};

// ─── Supabase ───────────────────────────────────────────────────────────────

/** Ошибка базы → DataError: тексты триггеров оплаты — как есть (по-русски). */
function dataError(e: unknown) {
  const { message = "", code = "" } =
    (e as { message?: string; code?: string } | null) ?? {};
  if (code === "PGRST202" || code === "42883") return new SchemaPendingError();
  return /[а-яё]/i.test(message) && !/row-level security/i.test(message)
    ? new DataError(message)
    : toDataError(e);
}

async function run<T>(
  query: PromiseLike<{ data: T | null; error: unknown }>,
): Promise<T> {
  const { data, error } = await query;
  if (error) throw dataError(error);
  return data as T;
}

const client = () => createClient();

/** Все строки запроса пакетами: для должников и выгрузок. */
const readAll = <T>(read: Parameters<typeof readAllPages<T>>[0]) =>
  readAllPages<T>(read).catch((e: unknown) => {
    throw dataError(e);
  });

/** Страница списка с маршрута /api/admin/payments/*. */
async function getPage<T>(url: string): Promise<Page<T>> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store" });
  } catch {
    throw new DataError(tr("errors.supabase.net_soedineniya_s_serverom"));
  }
  const body = (await res.json().catch(() => null)) as
    (Page<T> & { error?: string }) | null;
  if (!res.ok || !body)
    throw new DataError(body?.error ?? tr("errors.payments_api.server_otvetil", { status: res.status }));
  return body;
}

const scheduleJson = (items: ScheduleItem[]) =>
  items.map((s) => ({ due: s.dueDate, amount: s.amount }));

/** Загрузка в Storage по подписанной ссылке через XHR — ради прогресса. */
async function uploadReceipt(
  path: string,
  file: File,
  type: ReceiptType,
  onProgress?: (percent: number) => void,
) {
  const { data, error } = await client()
    .storage.from("payment-receipts")
    .createSignedUploadUrl(path);
  if (error || !data) throw dataError(error);
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", data.signedUrl);
    if (SUPABASE_PUBLISHABLE_KEY)
      xhr.setRequestHeader("apikey", SUPABASE_PUBLISHABLE_KEY);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        onProgress?.(Math.min(99, (e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let body: Record<string, unknown> = { statusCode: String(xhr.status) };
      try {
        body = { ...body, ...JSON.parse(xhr.responseText) };
      } catch {}
      reject(toDataError(body));
    };
    xhr.onerror = () =>
      reject(new DataError(tr("errors.supabase.net_soedineniya_s_serverom_supabase")));
    const body = new FormData();
    body.append("cacheControl", "3600");
    body.append("", new File([file], file.name, { type }));
    xhr.send(body);
  });
  onProgress?.(100);
}

/** Тип файла по первым байтам; не PDF/JPEG/PNG или больше 5 МБ — ошибка. */
async function checkReceiptFile(file: File): Promise<ReceiptType> {
  if (file.size > RECEIPT_MAX_BYTES) throw new DataError(RECEIPT_SIZE_ERROR());
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const type = receiptTypeOf(head);
  if (!type) throw new DataError(RECEIPT_TYPE_ERROR());
  return type;
}

function openUrl(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  a.target = "_blank";
  a.click();
}

const supabaseApi = {
  // ---------- Студент
  /** Свои планы (с графиком) и чеки — RLS отдаёт только своё. */
  async myTuition(): Promise<{
    plans: TuitionPlan[];
    payments: PaymentRecord[];
  }> {
    const [plans, payments] = await Promise.all([
      run<PlanRow[]>(
        client()
          .from("tuition_plans")
          .select(PLAN_COLUMNS)
          .order("academic_year", { ascending: false }),
      ),
      run<PaymentRow[]>(
        client()
          .from("payments")
          .select(PAYMENT_COLUMNS)
          .order("created_at", { ascending: false })
          .limit(500),
      ),
    ]);
    return { plans: plans.map(mapPlan), payments: payments.map(mapPayment) };
  },

  /**
   * Чек: файл — в свою папку ({institution}/{uid}/<uuid>.<ext>), затем
   * сервер проверяет содержимое и вставляет строку (POST /api/payments).
   */
  async submitReceipt(
    input: ReceiptSubmit,
    onProgress?: (percent: number) => void,
  ): Promise<PaymentRecord> {
    const errors = receiptInputErrors(input, almatyToday());
    const first = errors.amount ?? errors.paidOn;
    if (first) throw new DataError(first);
    const type = await checkReceiptFile(input.file);
    const supabase = client();
    const [{ data: user }, institution] = await Promise.all([
      supabase.auth.getUser(),
      run<string>(supabase.rpc("current_institution")),
    ]);
    if (!user.user) throw new DataError(tr("errors.route_auth.sessiya_istekla_voydite_snova"));
    const path = receiptPath(
      institution,
      user.user.id,
      crypto.randomUUID(),
      type,
    );
    await uploadReceipt(path, input.file, type, onProgress);
    let res: Response;
    try {
      res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          planId: input.planId,
          amount: input.amount,
          paidOn: input.paidOn,
          path,
          fileName: input.file.name.slice(0, 200),
        }),
      });
    } catch {
      throw new DataError(tr("errors.supabase.net_soedineniya_s_serverom"));
    }
    const body = (await res.json().catch(() => null)) as {
      payment?: PaymentRow;
      error?: string;
    } | null;
    if (!res.ok || !body?.payment)
      throw new DataError(body?.error ?? tr("errors.payments_api.server_otvetil", { status: res.status }));
    return mapPayment(body.payment);
  },

  /** Временная ссылка на файл чека (60 с) — владельцу и админу (RLS). */
  async receiptUrl(p: PaymentRecord, download = false) {
    const { data, error } = await client()
      .storage.from("payment-receipts")
      .createSignedUrl(
        p.storagePath,
        RECEIPT_URL_TTL_SEC,
        download ? { download: receiptDownloadName(p) } : undefined,
      );
    if (error || !data) throw dataError(error);
    return data.signedUrl;
  },

  // ---------- Админ
  /** Страница вкладки «Планы»: фильтры и порядок — на сервере. */
  planPage(filter: PlanListFilter, page: number) {
    return getPage<PlanListRow>(
      listUrl("/api/admin/payments/plans", {
        ...filter,
        page,
        pageSize: PAGE_SIZE_DEFAULT,
      }),
    );
  },

  /** Страница очереди «На проверке»: поиск и группа — на сервере. */
  receiptPage(filter: ReceiptListFilter, page: number) {
    return getPage<ReceiptListRow>(
      listUrl("/api/admin/payments/receipts", {
        ...filter,
        page,
        pageSize: PAGE_SIZE_DEFAULT,
      }),
    );
  },

  /** Итоги учебного года и годы с планами — считает база. */
  async yearTotals(year: number): Promise<TuitionTotals> {
    const r = await run<{
      plans: number;
      due: number;
      paid: number;
      without_plan: number;
      years: number[];
    } | null>(client().rpc("tuition_year_totals", { p_year: year }));
    return {
      plans: r?.plans ?? 0,
      due: Number(r?.due ?? 0),
      paid: Number(r?.paid ?? 0),
      withoutPlan: r?.without_plan ?? 0,
      years: r?.years ?? [],
    };
  },

  /** Все пары «студент × год» — импорт и «Применить к группе». */
  async planKeys(): Promise<{ studentId: string; academicYear: number }[]> {
    const rows = await readAll<{
      student_id: string;
      academic_year: number;
    }>((from, to) =>
      client()
        .from("tuition_plans")
        .select("student_id, academic_year")
        .order("id")
        .range(from, to),
    );
    return rows.map((r) => ({
      studentId: r.student_id,
      academicYear: r.academic_year,
    }));
  },

  /** Планы учреждения (с графиком): все или одного студента. */
  async listPlans(studentId?: string): Promise<TuitionPlan[]> {
    const rows = await readAll<PlanRow>((from, to) => {
      let q = client().from("tuition_plans").select(PLAN_COLUMNS);
      if (studentId) q = q.eq("student_id", studentId);
      return q.order("id").range(from, to);
    });
    return rows.map(mapPlan);
  },

  /** Чеки учреждения (или одного студента), новые сверху. */
  async listPayments(studentId?: string): Promise<PaymentRecord[]> {
    const rows = await readAll<PaymentRow>((from, to) => {
      let q = client().from("payments").select(PAYMENT_COLUMNS);
      if (studentId) q = q.eq("student_id", studentId);
      return q
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to);
    });
    return rows.map(mapPayment);
  },

  /**
   * Реквизиты для оплаты своего учреждения (institution_settings, миграция
   * 20261113120000_payment_details); пусто — не заданы. Колонки ещё нет —
   * SchemaPendingError.
   */
  async paymentDetails(): Promise<string> {
    const row = await run<{ payment_details: string | null } | null>(
      client()
        .from("institution_settings")
        .select("payment_details")
        .maybeSingle(),
    );
    return row?.payment_details ?? "";
  },

  /** Сохранить реквизиты (только админ своего учреждения; в журнал — триггер). */
  async savePaymentDetails(text: string) {
    const value = text.trim();
    if (value.length > PAYMENT_DETAILS_MAX)
      throw new DataError(
        tr("errors.payments_api.rekvizity_ne_dlinnee_simvolov", { PAYMENT_DETAILS_MAX }),
      );
    const institution = await run<string>(client().rpc("current_institution"));
    const rows = await run<{ institution_id: string }[]>(
      client()
        .from("institution_settings")
        .update({ payment_details: value })
        .eq("institution_id", institution)
        .select("institution_id"),
    );
    if (!rows.length)
      throw new DataError(tr("errors.payments_api.izmenyat_rekvizity_mozhet_tolko_administ"));
  },

  async pendingCount(): Promise<number> {
    const { count, error } = await client()
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    if (error) throw dataError(error);
    return count ?? 0;
  },

  async savePlan(
    studentId: string,
    year: number,
    input: TuitionPlanInput,
  ): Promise<string> {
    const invalid = tuitionPlanErrors(input);
    if (invalid) throw new DataError(invalid);
    return run<string>(
      client().rpc("save_tuition_plan", {
        p_student: studentId,
        p_year: year,
        p_total: input.total,
        p_discount: input.discount,
        p_comment: input.comment ?? "",
        p_schedule: scheduleJson(input.schedule),
      }),
    );
  },

  async deletePlan(id: string) {
    const deleted = await run<{ id: string }[]>(
      client().from("tuition_plans").delete().eq("id", id).select("id"),
    ).catch((e: unknown) => {
      if ((e as DataError).message === "Запись связана с другими данными")
        throw new DataError(
          tr("errors.payments_api.po_planu_uzhe_est_cheki"),
        );
      throw e;
    });
    if (!deleted.length) throw new DataError(tr("errors.payments_api.plan_ne_nayden"));
  },

  async applyToGroup(
    group: string,
    year: number,
    input: TuitionPlanInput,
    replace: boolean,
  ): Promise<ApplyResult> {
    const invalid = tuitionPlanErrors(input);
    if (invalid) throw new DataError(invalid);
    return run<ApplyResult>(
      client().rpc("apply_tuition_plan", {
        p_group: group,
        p_year: year,
        p_total: input.total,
        p_discount: input.discount,
        p_comment: input.comment ?? "",
        p_schedule: scheduleJson(input.schedule),
        p_replace: replace,
      }),
    );
  },

  async importPlans(rows: TuitionImportRow[]): Promise<ImportResult> {
    const ok = rows.filter((r) => !r.errors.length);
    const res = await run<{
      added: number[];
      updated: number[];
      failed: { row: number; message: string }[];
    }>(
      client().rpc("import_tuition_plans", {
        p_rows: ok.map((r) => ({
          row: r.row,
          student_id: r.studentId,
          academic_year: r.academicYear,
          total: r.total,
          discount: r.discount,
          schedule: scheduleJson(r.schedule),
        })),
      }),
    );
    return {
      added: res.added.length,
      updated: res.updated.length,
      failed: res.failed.map((f) => ({
        row: Number(f.row),
        message: dataError(f).message,
      })),
    };
  },

  async confirm(id: string, amount: number) {
    await updateOne(id, { status: "confirmed", confirmed_amount: amount });
  },

  async reject(id: string, reason: string) {
    const invalid = reasonError(reason, tr("errors.payments_api.otkloneniya"));
    if (invalid) throw new DataError(invalid);
    await updateOne(id, { status: "rejected", reject_reason: reason.trim() });
  },

  async annul(id: string, reason: string) {
    const invalid = reasonError(reason, tr("errors.payments_api.annulirovaniya"));
    if (invalid) throw new DataError(invalid);
    await updateOne(id, { status: "annulled", annul_reason: reason.trim() });
  },

  /** Журнал действий по оплате: планы и чеки, новые сверху. */
  async journal(): Promise<PaymentJournalEntry[]> {
    const rows = await run<
      {
        id: number;
        action: string;
        table_name: "payments" | "tuition_plans";
        record_id: string | null;
        old_data: Record<string, unknown> | null;
        new_data: Record<string, unknown> | null;
        created_at: string;
        actor_id: string | null;
      }[]
    >(
      client()
        .from("audit_log")
        .select(
          "id, action, table_name, record_id, old_data, new_data, created_at, actor_id",
        )
        .in("table_name", ["payments", "tuition_plans"])
        .order("id", { ascending: false })
        .limit(200),
    );
    return rows.map((r) => ({
      id: String(r.id),
      action: r.action,
      table: r.table_name,
      recordId: r.record_id,
      oldData: r.old_data,
      newData: r.new_data,
      createdAt: r.created_at,
      actorId: r.actor_id,
    }));
  },

  /** Имена тех, кто проверял (профили своего учреждения). */
  async people(ids: string[]): Promise<Record<string, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return {};
    const rows = await run<{ id: string; full_name: string | null }[]>(
      client().from("profiles").select("id, full_name").in("id", unique),
    );
    return Object.fromEntries(rows.map((r) => [r.id, r.full_name ?? ""]));
  },
};

async function updateOne(id: string, patch: Record<string, unknown>) {
  const updated = await run<{ id: string }[]>(
    client().from("payments").update(patch).eq("id", id).select("id"),
  );
  if (!updated.length) throw new DataError(tr("errors.payments_api.chek_ne_nayden"));
}

// ─── Демо (localStorage) ────────────────────────────────────────────────────

/**
 * Демо-база оплаты. Ключ — не «blk:…»: при выходе (clearLocalData) она,
 * как и blk:data, остаётся — иначе админ подтвердил, а студент не увидит.
 */
export const DEMO_KEY = "blk-payments-demo";
const DEMO_VERSION = 1;

type DemoStore = {
  v: number;
  plans: TuitionPlan[];
  payments: PaymentRecord[];
  /** Реквизиты для оплаты (демо) */
  details?: string;
};

/** Файлы чеков демо — только в памяти вкладки (localStorage мал для 5 МБ). */
const demoFiles = new Map<string, string>();

async function demoSeed(): Promise<DemoStore> {
  // Демо-данные — только в демо-режиме (в бандл кабинета с Supabase не нужны)
  const db = (await import("./seed")).createSeed();
  const year = academicYear();
  const today = almatyToday();
  const plans: TuitionPlan[] = [];
  const payments: PaymentRecord[] = [];
  const paid = db.students.filter(
    (s) => s.funding === "Платное" && !s.archivedAt,
  );
  const dates = monthlyDates(`${year}-09-10`, 4, 2);
  paid.forEach((s, i) => {
    const total = i % 2 ? 720_000 : 600_000;
    const discount = i % 4 === 0 ? 60_000 : 0;
    const plan: TuitionPlan = {
      id: crypto.randomUUID(),
      studentId: s.id,
      academicYear: year,
      total,
      discount,
      comment: discount ? "Скидка 10% — отличник" : "",
      updatedAt: new Date().toISOString(),
      schedule: splitEvenly(total - discount, 4).map((amount, k) => ({
        id: crypto.randomUUID(),
        dueDate: dates[k],
        amount,
      })),
    };
    plans.push(plan);
    const receipt = (
      amount: number,
      paidOn: string,
      status: PaymentStatus,
      extra: Partial<PaymentRecord> = {},
    ) => {
      if (paidOn > today) return;
      payments.push({
        id: crypto.randomUUID(),
        studentId: s.id,
        planId: plan.id,
        amount,
        paidOn,
        fileName: tr("errors.payments_api.chek_pdf", { paidOn }),
        sizeBytes: 182_000,
        mimeType: "application/pdf",
        storagePath: `demo/${s.id}/${paidOn}.pdf`,
        status,
        confirmedAmount: status === "confirmed" ? amount : null,
        rejectReason: null,
        reviewedAt: status === "pending" ? null : `${paidOn}T10:00:00.000Z`,
        reviewedBy: null,
        annulReason: null,
        annulledAt: null,
        createdAt: `${paidOn}T09:00:00.000Z`,
        ...extra,
      });
    };
    // У разных студентов — разное: оплачено, на проверке, отклонено, долг
    const first = plan.schedule[0];
    if (i % 3 !== 2) receipt(first.amount, first.dueDate, "confirmed");
    if (i % 3 === 0)
      receipt(
        plan.schedule[1].amount,
        almatyDate(new Date().toISOString()),
        "pending",
      );
    if (i % 3 === 1)
      receipt(50_000, first.dueDate, "rejected", {
        rejectReason: tr("errors.payments_api.na_cheke_ne_vidna_summa"),
      });
  });
  return { v: DEMO_VERSION, plans, payments };
}

async function demoLoad(): Promise<DemoStore> {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      const s = JSON.parse(raw) as DemoStore;
      if (s.v === DEMO_VERSION) return s;
    }
  } catch {}
  // Один засев на вкладку: параллельные запросы (сайдбар, список, чеки)
  // иначе создали бы разные демо-базы с разными id планов
  seeding ??= demoSeed().then((s) => {
    demoSave(s);
    return s;
  });
  return structuredClone(await seeding);
}

let seeding: Promise<DemoStore> | null = null;

function demoSave(s: DemoStore) {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify(s));
  } catch {}
}

const demoStudentId = async () =>
  (await import("./session")).CURRENT_STUDENT_ID;

async function demoUpdate(id: string, fn: (p: PaymentRecord) => PaymentRecord) {
  const s = await demoLoad();
  const p = s.payments.find((x) => x.id === id);
  if (!p) throw new DataError(tr("errors.payments_api.chek_ne_nayden"));
  const next = fn(p);
  s.payments = s.payments.map((x) => (x.id === id ? next : x));
  demoSave(s);
}

function demoSavePlan(
  s: DemoStore,
  studentId: string,
  year: number,
  input: TuitionPlanInput,
) {
  const existing = s.plans.find(
    (p) => p.studentId === studentId && p.academicYear === year,
  );
  const plan: TuitionPlan = {
    id: existing?.id ?? crypto.randomUUID(),
    studentId,
    academicYear: year,
    total: input.total,
    discount: input.discount,
    comment: (input.comment ?? "").trim(),
    updatedAt: new Date().toISOString(),
    schedule: input.schedule.map((x) => ({
      ...x,
      id: x.id ?? crypto.randomUUID(),
    })),
  };
  s.plans = existing
    ? s.plans.map((p) => (p.id === existing.id ? plan : p))
    : [...s.plans, plan];
  return plan;
}

const demoApi: typeof supabaseApi = {
  async myTuition() {
    const s = await demoLoad();
    const id = await demoStudentId();
    return {
      plans: s.plans
        .filter((p) => p.studentId === id)
        .sort((a, b) => b.academicYear - a.academicYear),
      payments: s.payments
        .filter((p) => p.studentId === id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  },

  async submitReceipt(input, onProgress) {
    const errors = receiptInputErrors(input, almatyToday());
    const first = errors.amount ?? errors.paidOn;
    if (first) throw new DataError(first);
    const type = await checkReceiptFile(input.file);
    const s = await demoLoad();
    const studentId = await demoStudentId();
    if (
      !s.plans.some((p) => p.id === input.planId && p.studentId === studentId)
    )
      throw new DataError(tr("errors.payments_api.plan_oplaty_ne_nayden"));
    const mine = s.payments.filter((p) => p.studentId === studentId);
    if (
      mine.filter((p) => p.status === "pending").length >= PAYMENT_PENDING_MAX
    )
      throw new DataError(
        tr("errors.payments_api.ne_bolshe_chekov_na_proverke", { PAYMENT_PENDING_MAX }),
      );
    const dayAgo = new Date(Date.now() - 864e5).toISOString();
    if (mine.filter((p) => p.createdAt > dayAgo).length >= PAYMENT_DAILY_MAX)
      throw new DataError(
        tr("errors.payments_api.ne_bolshe_chekov_v_sutki", { PAYMENT_DAILY_MAX }),
      );
    onProgress?.(100);
    const id = crypto.randomUUID();
    const path = receiptPath("demo", studentId, id, type);
    demoFiles.set(path, URL.createObjectURL(input.file));
    const payment: PaymentRecord = {
      id,
      studentId,
      planId: input.planId,
      amount: input.amount,
      paidOn: input.paidOn,
      fileName: input.file.name.slice(0, 200),
      sizeBytes: input.file.size,
      mimeType: type,
      storagePath: path,
      status: "pending",
      confirmedAmount: null,
      rejectReason: null,
      reviewedAt: null,
      reviewedBy: null,
      annulReason: null,
      annulledAt: null,
      createdAt: new Date().toISOString(),
    };
    s.payments = [payment, ...s.payments];
    demoSave(s);
    return payment;
  },

  async receiptUrl(p) {
    const url = demoFiles.get(p.storagePath);
    if (!url)
      throw new DataError(
        tr("errors.payments_api.v_demo_rezhime_fayl_cheka"),
      );
    return url;
  },

  async planPage(filter, page) {
    const [db, s] = await Promise.all([demoDatabase(), demoLoad()]);
    const plans = new Map(
      s.plans
        .filter((p) => p.academicYear === filter.year)
        .map((p) => [p.studentId, p]),
    );
    const today = almatyToday();
    const rows = db.students
      .filter(
        (x) =>
          ((x.funding === "Платное" && !x.archivedAt) || plans.has(x.id)) &&
          (!filter.group || x.group === filter.group) &&
          matchesStudent(filter.query, x.name, x.id),
      )
      .map((x): PlanListRow => {
        const plan = plans.get(x.id) ?? null;
        return {
          student: {
            id: x.id,
            name: x.name,
            group: x.group,
            funding: x.funding,
          },
          plan,
          summary: plan
            ? tuitionSummary(
                plan,
                s.payments.filter((p) => p.planId === plan.id),
                today,
              )
            : null,
        };
      })
      .filter(
        (r) =>
          filter.show === "all" ||
          (filter.show === "noplan" && !r.plan) ||
          (filter.show === "debt" && !!r.summary && r.summary.remaining > 0),
      )
      .sort(
        (a, b) =>
          compareGroupCodes(a.student.group, b.student.group) ||
          a.student.name.localeCompare(b.student.name, "ru"),
      );
    return pageOf(rows, { page, pageSize: PAGE_SIZE_DEFAULT });
  },

  async receiptPage(filter, page) {
    const [db, s] = await Promise.all([demoDatabase(), demoLoad()]);
    const today = almatyToday();
    const rows = s.payments
      .filter((p) => p.status === "pending")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .flatMap((payment): ReceiptListRow[] => {
        const student = db.students.find((x) => x.id === payment.studentId);
        const name = student?.name ?? payment.studentId;
        const group = student?.group ?? "";
        if (
          (filter.group && group !== filter.group) ||
          !matchesStudent(filter.query, name, payment.studentId)
        )
          return [];
        const plan = s.plans.find((p) => p.id === payment.planId);
        return [
          {
            payment,
            studentName: name,
            group,
            summary: plan
              ? tuitionSummary(
                  plan,
                  s.payments.filter((p) => p.planId === plan.id),
                  today,
                )
              : null,
          },
        ];
      });
    return pageOf(rows, { page, pageSize: PAGE_SIZE_DEFAULT });
  },

  async yearTotals(year) {
    const [db, s] = await Promise.all([demoDatabase(), demoLoad()]);
    const today = almatyToday();
    const plans = s.plans.filter((p) => p.academicYear === year);
    const summaries = plans.map((p) =>
      tuitionSummary(
        p,
        s.payments.filter((x) => x.planId === p.id),
        today,
      ),
    );
    return {
      plans: plans.length,
      due: summaries.reduce((sum, x) => sum + x.due, 0),
      paid: summaries.reduce((sum, x) => sum + x.paid, 0),
      withoutPlan: db.students.filter(
        (x) =>
          x.funding === "Платное" &&
          !x.archivedAt &&
          !plans.some((p) => p.studentId === x.id),
      ).length,
      years: [...new Set(s.plans.map((p) => p.academicYear))],
    };
  },

  async planKeys() {
    return (await demoLoad()).plans.map((p) => ({
      studentId: p.studentId,
      academicYear: p.academicYear,
    }));
  },

  async listPlans(studentId) {
    const s = await demoLoad();
    return studentId
      ? s.plans.filter((p) => p.studentId === studentId)
      : s.plans;
  },

  async listPayments(studentId) {
    const s = await demoLoad();
    return s.payments
      .filter((p) => !studentId || p.studentId === studentId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async paymentDetails() {
    return (await demoLoad()).details ?? "";
  },

  async savePaymentDetails(text) {
    const value = text.trim();
    if (value.length > PAYMENT_DETAILS_MAX)
      throw new DataError(
        tr("errors.payments_api.rekvizity_ne_dlinnee_simvolov", { PAYMENT_DETAILS_MAX }),
      );
    const s = await demoLoad();
    s.details = value;
    demoSave(s);
  },

  async pendingCount() {
    return (await demoLoad()).payments.filter((p) => p.status === "pending")
      .length;
  },

  async savePlan(studentId, year, input) {
    const invalid = tuitionPlanErrors(input);
    if (invalid) throw new DataError(invalid);
    const s = await demoLoad();
    const plan = demoSavePlan(s, studentId, year, input);
    demoSave(s);
    return plan.id;
  },

  async deletePlan(id) {
    const s = await demoLoad();
    if (s.payments.some((p) => p.planId === id))
      throw new DataError(
        tr("errors.payments_api.po_planu_uzhe_est_cheki"),
      );
    s.plans = s.plans.filter((p) => p.id !== id);
    demoSave(s);
  },

  async applyToGroup(group, year, input, replace) {
    const invalid = tuitionPlanErrors(input);
    if (invalid) throw new DataError(invalid);
    const db = await demoDatabase();
    const s = await demoLoad();
    const result: ApplyResult = {
      applied: 0,
      replaced: 0,
      skipped: 0,
      students: 0,
    };
    for (const st of db.students.filter(
      (x) =>
        x.group === group &&
        x.funding === "Платное" &&
        !x.archivedAt &&
        x.status === "Активен",
    )) {
      result.students++;
      const has = s.plans.some(
        (p) => p.studentId === st.id && p.academicYear === year,
      );
      if (has && !replace) {
        result.skipped++;
        continue;
      }
      demoSavePlan(s, st.id, year, input);
      if (has) result.replaced++;
      else result.applied++;
    }
    demoSave(s);
    return result;
  },

  async importPlans(rows) {
    const s = await demoLoad();
    const result: ImportResult = { added: 0, updated: 0, failed: [] };
    for (const r of rows.filter((x) => !x.errors.length)) {
      const has = s.plans.some(
        (p) => p.studentId === r.studentId && p.academicYear === r.academicYear,
      );
      demoSavePlan(s, r.studentId!, r.academicYear!, {
        total: r.total!,
        discount: r.discount,
        schedule: r.schedule,
      });
      if (has) result.updated++;
      else result.added++;
    }
    demoSave(s);
    return result;
  },

  async confirm(id, amount) {
    await demoUpdate(id, (p) => {
      if (p.status !== "pending")
        throw new DataError(tr("errors.payments_api.chek_uzhe_proveren_izmenit_nelzya"));
      return {
        ...p,
        status: "confirmed",
        confirmedAmount: amount,
        reviewedAt: new Date().toISOString(),
      };
    });
  },

  async reject(id, reason) {
    const invalid = reasonError(reason, tr("errors.payments_api.otkloneniya"));
    if (invalid) throw new DataError(invalid);
    await demoUpdate(id, (p) => {
      if (p.status !== "pending")
        throw new DataError(tr("errors.payments_api.chek_uzhe_proveren_izmenit_nelzya"));
      return {
        ...p,
        status: "rejected",
        rejectReason: reason.trim(),
        reviewedAt: new Date().toISOString(),
      };
    });
  },

  async annul(id, reason) {
    const invalid = reasonError(reason, tr("errors.payments_api.annulirovaniya"));
    if (invalid) throw new DataError(invalid);
    await demoUpdate(id, (p) => {
      if (p.status !== "confirmed")
        throw new DataError(tr("errors.payments_api.annulirovat_mozhno_tolko_podtverzhdennyy"));
      return {
        ...p,
        status: "annulled",
        annulReason: reason.trim(),
        annulledAt: new Date().toISOString(),
      };
    });
  },

  async journal() {
    return [];
  },

  async people() {
    return {};
  },
};

/** Демо-база кабинетов (студенты, основа обучения) — как у LocalDataProvider. */
async function demoDatabase() {
  const { createLocalStore } = await import("./store");
  return createLocalStore().getSnapshot();
}

export const paymentsApi = isSupabaseConfigured ? supabaseApi : demoApi;

/** Подтверждённая сумма к показу: исправленная админом — она. */
export { countedAmount };

/** Скачать или открыть файл чека (временная ссылка). */
export async function openReceipt(p: PaymentRecord, download = false) {
  openUrl(await paymentsApi.receiptUrl(p, download));
}

/** Таблиц оплаты ещё нет в базе (код раньше миграции). */
export const isSchemaPending = (e: unknown) => e instanceof SchemaPendingError;

/** Чек строкой базы — для маршрута (проверка пути). */
export { isOwnReceiptPath };
