import { NextResponse } from "next/server";
import { DEV_ENV_KEYS, DEV_ENV_REQUIRED } from "@/lib/dev/env-keys";
import type { DevServerHealth } from "@/lib/dev/types";
import { APP_VERSION } from "@/lib/data/profile";
import { requireDeveloper } from "@/lib/supabase/route-auth";

export const dynamic = "force-dynamic";

/**
 * GET — состояние сервера для панели разработчика: задержка базы (медиана
 * трёх app_status() отсюда), какие переменные окружения заданы (только
 * true/false, значения не отдаются), окружение деплоя.
 */
export async function GET(request: Request) {
  const auth = await requireDeveloper(request);
  if (!auth.ok) return auth.response;

  const timings: number[] = [];
  let dbError: string | null = null;
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    const { error } = await auth.supabase.rpc("app_status");
    if (error) {
      dbError = error.message;
      break;
    }
    timings.push(performance.now() - started);
  }
  timings.sort((a, b) => a - b);

  const env: DevServerHealth["env"] = DEV_ENV_KEYS.map((key) => ({
    key,
    set: Boolean(process.env[key]?.trim()),
    required: DEV_ENV_REQUIRED.includes(key),
  }));

  return NextResponse.json<DevServerHealth>(
    {
      dbLatencyMs: timings.length
        ? Math.round(timings[Math.floor(timings.length / 2)])
        : null,
      dbError,
      env,
      deployment: {
        env: process.env.VERCEL_ENV ?? null,
        region: process.env.VERCEL_REGION ?? null,
        commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      },
      version: APP_VERSION,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
