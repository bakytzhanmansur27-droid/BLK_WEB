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
};

/** Какие переменные окружения заданы на сервере (только факт). */
export const DEV_ENV_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "NEXT_PUBLIC_SITE_URL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_FALLBACK_MODEL",
  "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
  "PUSH_DISPATCH_SECRET",
  "CRON_SECRET",
] as const;
export type DevEnvKey = (typeof DEV_ENV_KEYS)[number];

/** Без этих переменных часть платформы не работает (остальные — по умолчанию). */
export const DEV_ENV_REQUIRED: DevEnvKey[] = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "NEXT_PUBLIC_SITE_URL",
  "GEMINI_API_KEY",
  "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
  "PUSH_DISPATCH_SECRET",
  "CRON_SECRET",
];

/** GET /api/dev/health */
export type DevServerHealth = {
  /** Медиана трёх запросов app_status() из функции сервера, мс; null — база не ответила */
  dbLatencyMs: number | null;
  dbError: string | null;
  env: Record<DevEnvKey, boolean>;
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

export type AiDay = {
  date: string;
  requests: number;
  errors: number;
  overloaded: number;
  fallback: number;
  latency_ms: number | null;
};

/** dev_ai_usage() */
export type DevAiUsage = {
  last24: {
    requests: number;
    errors: number;
    overloaded: number;
    limit: number;
    fallback: number;
    latency_ms: number | null;
    latency_p95_ms: number | null;
    input_chars: number;
    output_chars: number;
  };
  features: {
    feature: string;
    requests: number;
    errors: number;
    latency_ms: number | null;
  }[];
  models: { model: string; requests: number }[];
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
};

/** dev_save_institution(): id null — новое учреждение. */
export type DevInstitutionInput = {
  id: string | null;
  name: string;
  city: string;
  contact: string;
  contractUntil: string | null;
  status: InstitutionStatus;
};

/** POST /api/dev/institutions/admin — пароль показывается один раз. */
export type DevCreatedAdmin = { email: string; password: string };
