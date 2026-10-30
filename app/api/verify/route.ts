import { NextResponse } from "next/server";
import { clientIp, verifyCertificate } from "@/lib/certificates/verify";
import { sameSite } from "@/lib/supabase/route-auth";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

/**
 * GET ?code=… — проверка подлинности справки без входа: учреждение, номер,
 * дата выдачи, ФИО с маской, статус (valid / revoked). Неизвестный код —
 * 404, лимит частоты — 429 с Retry-After (lib/certificates/verify.ts).
 * С чужого сайта (Origin) — 403: это не открытый API.
 */
export async function GET(request: Request) {
  if (!sameSite(request))
    return NextResponse.json(
      { error: "Запрос с чужого сайта отклонён" },
      { status: 403, headers: HEADERS },
    );
  const code = new URL(request.url).searchParams.get("code") ?? "";
  const result = await verifyCertificate(code, clientIp(request.headers));
  switch (result.status) {
    case "valid":
    case "revoked":
      return NextResponse.json(result, { headers: HEADERS });
    case "not_found":
      return NextResponse.json(
        { status: "not_found", error: "Справка не найдена" },
        { status: 404, headers: HEADERS },
      );
    case "rate_limited":
      return NextResponse.json(
        {
          status: "rate_limited",
          error: "Слишком много проверок — попробуйте через минуту",
        },
        {
          status: 429,
          headers: { ...HEADERS, "Retry-After": String(result.wait) },
        },
      );
    default:
      return NextResponse.json(
        { status: "unavailable", error: "Проверка временно недоступна" },
        { status: 503, headers: HEADERS },
      );
  }
}
