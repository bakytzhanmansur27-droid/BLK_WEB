import type { NextRequest } from "next/server";
import { contentSecurityPolicy, createNonce, NONCE_HEADER } from "@/lib/security/csp";
import { updateSession } from "@/lib/supabase/proxy";

/**
 * Next.js 16: бывший middleware.ts. Обновляет сессию Supabase и ставит
 * Content-Security-Policy с nonce этого запроса (Next.js берёт nonce из
 * заголовка запроса и ставит его своим скриптам).
 */
export async function proxy(request: NextRequest) {
  const nonce = createNonce();
  const csp = contentSecurityPolicy({
    nonce,
    dev: process.env.NODE_ENV === "development",
    https: request.nextUrl.protocol === "https:",
  });
  const response = await updateSession(request, {
    [NONCE_HEADER]: nonce,
    "content-security-policy": csp,
  });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Всё, кроме статики, картинок и service worker'а
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webmanifest)$).*)",
  ],
};
