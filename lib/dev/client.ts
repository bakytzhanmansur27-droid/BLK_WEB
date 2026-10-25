/**
 * Запросы панели разработчика из браузера. Все данные — RPC dev_* (проверка
 * is_developer() в базе) и /api/dev/* (requireDeveloper). Только Supabase:
 * панель не входит в снимок базы (DataApi) — это агрегаты платформы.
 */
import { createClient } from "@/lib/supabase/client";
import type {
  AppStatus,
  DevAiUsage,
  DevCreatedAdmin,
  DevHealth,
  DevInstitution,
  DevInstitutionInput,
  DevServerHealth,
  DevTicket,
  DevUsage,
  GeminiPingResponse,
  TicketStatus,
} from "./types";

async function rpc<T>(name: string, args?: Record<string, unknown>) {
  const { data, error } = await createClient().rpc(name, args);
  if (error)
    throw new Error(
      error.code === "42501" ? "Нет доступа" : error.message || "Ошибка базы",
    );
  return data as T;
}

async function route<T>(path: string, init?: RequestInit) {
  const res = await fetch(path, { cache: "no-store", ...init });
  const body = (await res.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!res.ok || !body)
    throw new Error(body?.error ?? `Сервер ответил ${res.status}`);
  return body as T;
}

export const devApi = {
  health: () => rpc<DevHealth>("dev_health"),
  serverHealth: () => route<DevServerHealth>("/api/dev/health"),
  pingGemini: () =>
    route<GeminiPingResponse>("/api/dev/gemini-ping", { method: "POST" }),
  usage: () => rpc<DevUsage>("dev_usage"),
  ai: () => rpc<DevAiUsage>("dev_ai_usage"),
  tickets: () => rpc<DevTicket[]>("dev_tickets", { p_status: null }),
  setTicketStatus: (id: string, status: TicketStatus) =>
    rpc<void>("dev_set_ticket_status", { p_id: id, p_status: status }),
  replyTicket: (id: string, text: string) =>
    rpc<void>("dev_reply_ticket", { p_id: id, p_text: text }),
  institutions: () => rpc<DevInstitution[]>("dev_institutions"),
  saveInstitution: (input: DevInstitutionInput) =>
    rpc<string>("dev_save_institution", {
      p_id: input.id,
      p_name: input.name,
      p_city: input.city,
      p_contact: input.contact,
      p_contract_until: input.contractUntil,
      p_status: input.status,
      p_storage_quota_mb: input.storageQuotaMb,
    }),
  createAdmin: (input: {
    institutionId: string;
    email: string;
    fullName: string;
  }) =>
    route<DevCreatedAdmin>("/api/dev/institutions/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  resetMfa: (email: string) =>
    route<{ removed: number }>("/api/dev/mfa-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }),
  appStatus: () => rpc<AppStatus>("app_status"),
  setMaintenance: (input: {
    on: boolean;
    message: string;
    noticeAt: string | null;
    noticeText: string;
  }) =>
    rpc<AppStatus>("dev_set_maintenance", {
      p_on: input.on,
      p_message: input.message,
      p_notice_at: input.noticeAt,
      p_notice_text: input.noticeText,
    }),
};
