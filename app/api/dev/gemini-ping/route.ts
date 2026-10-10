import { NextResponse } from "next/server";
import {
  geminiApiKey,
  geminiFallbackModel,
  geminiModel,
  pingGemini,
} from "@/lib/ai/server";
import type { GeminiPingResponse } from "@/lib/dev/types";
import { requireDeveloper } from "@/lib/supabase/route-auth";

export const maxDuration = 30;

/**
 * POST — доступна ли Gemini: по одному короткому запросу к основной и
 * запасной модели. Только по кнопке в панели (тратит квоту), в ai_usage
 * не пишется.
 */
export async function POST(request: Request) {
  const auth = await requireDeveloper(request);
  if (!auth.ok) return auth.response;
  const apiKey = geminiApiKey();
  if (!apiKey)
    return NextResponse.json<GeminiPingResponse>({
      available: false,
      models: [],
    });
  const models = [...new Set([geminiModel(), geminiFallbackModel()])];
  return NextResponse.json<GeminiPingResponse>({
    available: true,
    models: await Promise.all(models.map((m) => pingGemini(m, apiKey))),
  });
}
