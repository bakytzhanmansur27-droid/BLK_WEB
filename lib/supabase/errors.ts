import { tr } from "@/lib/i18n";

/**
 * Ошибки Supabase на сервере: PostgrestError — не `instanceof Error` и при
 * 401 приходит с пустым message, AuthError — Error с code/status. Достаём
 * причину из любой из них, чтобы она попала в ответ, тост и лог.
 */
export type ErrorInfo = {
  message: string;
  code?: string;
  status?: number;
};

type Raw = {
  message?: unknown;
  code?: unknown;
  status?: unknown;
  details?: unknown;
  hint?: unknown;
};

export function errorInfo(e: unknown): ErrorInfo {
  const raw = (e && typeof e === "object" ? e : {}) as Raw;
  const code = typeof raw.code === "string" && raw.code ? raw.code : undefined;
  const status = typeof raw.status === "number" ? raw.status : undefined;
  const parts = [raw.message, raw.details, raw.hint].filter(
    (p): p is string => typeof p === "string" && p.trim() !== "",
  );
  let message = parts.join(" — ") || (typeof e === "string" ? e : "");

  // Неверный секретный ключ: шлюз Supabase отвечает 401 до базы и Auth
  if (status === 401 || /invalid api key/i.test(message))
    message =
      "Supabase отклонил секретный ключ (401 Invalid API key). Проверьте SUPABASE_SECRET_KEY в .env.local: Project Settings → API Keys → Secret keys, скопируйте ключ этого проекта целиком и перезапустите npm run dev";
  else if (code === "42501" || /permission denied/i.test(message))
    message = tr("errors.errors.net_prav_v_baze", { message });
  else if (!message)
    message = tr("errors.errors.neizvestnaya_oshibka_supabase", { value: status ? ` (HTTP ${status})` : "", value2: code ? tr("errors.errors.kod", { code }) : "" });

  return { message, code, status };
}

/**
 * Текст для логов сервера без личных данных: email, ИИН (12 цифр), телефоны
 * и значения из «Key (…)=(…)» Postgres (там бывают ФИО и email) заменяются.
 */
export function redact(text: string) {
  return text
    .replace(/[^\s@()<>"',;]+@[^\s@()<>"',;]+\.[^\s@()<>"',;]+/g, "[email]")
    .replace(/\)=\([^)]*\)/g, ")=(…)")
    .replace(/(?<!\d)\d{12}(?!\d)/g, "[iin]")
    .replace(/\+?\d[\d\s()-]{8,}\d/g, "[phone]")
    .slice(0, 500);
}

/**
 * Записать ошибку в лог сервера (Vercel) и вернуть её описание. В лог — только
 * место, код, статус и текст без личных данных (redact); сам объект ошибки,
 * тела запросов и тексты Blink в лог не пишем.
 */
export function logError(where: string, e: unknown): ErrorInfo {
  const info = errorInfo(e);
  console.error(`[${where}]`, redact(info.message), {
    code: info.code,
    status: info.status,
  });
  return info;
}
