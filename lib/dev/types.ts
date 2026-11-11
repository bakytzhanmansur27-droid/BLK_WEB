/**
 * Панель разработчика (/dev): типы ответов RPC dev_* и /api/dev/*.
 * Только агрегаты — без ФИО, email, ИИН, телефонов и оценок людей.
 */

/** app_status(): режим обслуживания, предупреждение, разработчик ли вошедший. */
export type AppStatus = {
  maintenance: boolean;
  message: string;
  /** ISO; только будущее время, иначе null */
  notice_at: string | null;
  notice_text: string;
  developer: boolean;
  /** Учреждение вошедшего приостановлено — вместо приложения /suspended */
  suspended: boolean;
  /** Вход по временному паролю — сначала /auth/change-password */
  must_change_password: boolean;
  /** Аккаунту нужна 2FA: админ и разработчик — всегда, остальным — если подключили */
  mfa_required: boolean;
  /** Сессия прошла 2FA (или она не нужна); false — сначала /auth/mfa */
  mfa_ok: boolean;
  /**
   * Принятая версия пользовательского соглашения (null — не принимал) и когда.
   * Ключей нет — база без миграции 20261119120000_terms_acceptance.
   */
  terms_version?: string | null;
  terms_accepted_at?: string | null;
};

/**
 * Переменная окружения сервера: только факт наличия. Список имён — на сервере
 * (lib/dev/env-keys.ts): имена серверных ключей в клиентский бандл не попадают
 * (npm run check:secrets).
 */
export type DevEnvVar = { key: string; set: boolean; required: boolean };

/** GET /api/dev/health */
export type DevServerHealth = {
  /** Медиана трёх запросов app_status() из функции сервера, мс; null — база не ответила */
  dbLatencyMs: number | null;
  dbError: string | null;
  env: DevEnvVar[];
  deployment: {
    env: string | null;
    region: string | null;
    commit: string | null;
  };
  version: string;
};

/** POST /api/dev/gemini-ping */
export type GeminiPing = {
  model: string;
  ok: boolean;
  status: number | "timeout" | "network";
  latencyMs: number;
};
export type GeminiPingResponse =
  { available: false; models: [] } | { available: true; models: GeminiPing[] };

export type CronJob = {
  job: string;
  schedule: string;
  active: boolean;
  last_status: string | null;
  last_start: string | null;
  last_end: string | null;
  last_message: string | null;
  runs_24h: number;
  failed_24h: number;
};

export type CronRun = {
  job: string | null;
  status: string;
  start: string;
  end: string | null;
  message: string | null;
};

/** dev_health() */
export type DevHealth = {
  checked_at: string;
  db_size: number;
  /** null — pg_cron не установлен */
  cron: CronJob[] | null;
  cron_recent: CronRun[] | null;
  /** null — pg_net не установлен */
  net: { code: string; count: number }[] | null;
  push: {
    waiting: number;
    sending: number;
    retry: number;
    sent_24h: number;
    oldest_waiting: string | null;
    subscriptions: number;
    subscribed_users: number;
  };
};

export type UsageDay = {
  date: string;
  grades: number;
  attendance: number;
  submissions: number;
  tests: number;
  notifications: number;
  push: number;
};

/** dev_usage() */
export type DevUsage = {
  roles: Partial<Record<"admin" | "teacher" | "student", number>>;
  active_24h: number;
  active_7d: number;
  days: UsageDay[];
};

/**
 * Исход вызова — public.ai_usage_outcome(status, fallback_used), одна
 * классификация для всех карточек: кто ответил — по fallback_used, не по
 * status (старые строки ответа запасной — status ok + fallback_used).
 */
export type AiDay = {
  date: string;
  requests: number;
  /** error + refused */
  errors: number;
  /** refused: не ответила ни одна модель */
  overloaded: number;
  /** Ответила основная / запасная */
  primary: number;
  fallback: number;
  latency_ms: number | null;
};

/** dev_ai_usage() */
export type DevAiUsage = {
  last24: {
    requests: number;
    errors: number;
    /** Ответила основная / запасная модель */
    primary_answers: number;
    fallback_answers: number;
    /** Ответов 429 от Google (сумма ai_usage.http_429) */
    http_429: number;
    /** Ни одна модель не ответила — пользователю «ИИ сейчас перегружен» */
    overloaded_refusals: number;
    latency_ms: number | null;
    latency_p95_ms: number | null;
    /** Средняя задержка ответов основной / запасной (вместе с ожиданием основной) */
    latency_primary_ms: number | null;
    latency_fallback_ms: number | null;
    input_chars: number;
    output_chars: number;
  };
  features: {
    feature: string;
    requests: number;
    errors: number;
    latency_ms: number | null;
  }[];
  /** По модели последней попытки: вызовов, ответов, задержка ответов */
  models: {
    model: string;
    requests: number;
    answers: number;
    latency_ms: number | null;
  }[];
  days: AiDay[];
};

export const TICKET_STATUSES = ["new", "in_progress", "done"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  new: "Новое",
  in_progress: "В работе",
  done: "Решено",
};

/** Обращение в панели: роль и текст, без автора. */
export type DevTicket = {
  id: string;
  created_at: string;
  role: "admin" | "teacher" | "student";
  /** Учреждение автора; null — аккаунт без учреждения */
  institution_id: string | null;
  institution: string | null;
  message: string;
  page: string;
  user_agent: string;
  app_version: string;
  status: TicketStatus;
  dev_reply: string | null;
  replied_at: string | null;
  updated_at: string;
};

/** Статус учреждения: suspended — вход его пользователей закрыт (/suspended). */
export type InstitutionStatus = "active" | "suspended";
export const INSTITUTION_STATUS_LABEL: Record<InstitutionStatus, string> = {
  active: "Активно",
  suspended: "Приостановлено",
};

/** dev_institutions(): учреждение и только количества людей. */
export type DevInstitution = {
  id: string;
  name: string;
  city: string;
  contact: string;
  /** YYYY-MM-DD; null — без срока */
  contract_until: string | null;
  status: InstitutionStatus;
  created_at: string;
  students: number;
  teachers: number;
  admins: number;
  /** Квота хранилища учреждения, МБ (institutions.storage_quota_mb) */
  storage_quota_mb: number;
  /** Занято файлами материалов и сдач, байт (storage_used()) */
  storage_used: number;
};

/** dev_save_institution(): id null — новое учреждение. */
export type DevInstitutionInput = {
  id: string | null;
  name: string;
  city: string;
  contact: string;
  contractUntil: string | null;
  status: InstitutionStatus;
  storageQuotaMb: number;
};

/** POST /api/dev/institutions/admin — пароль показывается один раз. */
export type DevCreatedAdmin = { email: string; password: string };
