import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured, requireSupabaseEnv } from "./env";
import { signedInHome } from "./home";

/**
 * Обновляет сессию Supabase на каждом запросе (вызывается из proxy.ts).
 * Вошедший пользователь на /login уходит в свой кабинет. Доступ к разделам
 * проверяет RoleGate на клиенте (и RLS в базе).
 */
export async function updateSession(request: NextRequest) {
  if (!isSupabaseConfigured) return NextResponse.next({ request });

  const { url, key } = requireSupabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([header, value]) =>
          response.headers.set(header, value),
        );
      },
    },
  });

  // Между созданием клиента и getClaims() ничего не выполнять —
  // иначе пользователей может случайно разлогинивать (рекомендация Supabase).
  await supabase.auth.getClaims();

  if (request.nextUrl.pathname === "/login") {
    const home = await signedInHome(supabase);
    if (home) {
      const redirect = NextResponse.redirect(new URL(home, request.url));
      // Обновлённые куки сессии переносим в ответ-редирект
      response.cookies
        .getAll()
        .forEach((cookie) => redirect.cookies.set(cookie));
      return redirect;
    }
  }

  // Возвращать именно этот response: в нём обновлённые куки сессии.
  return response;
}
