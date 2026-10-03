import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured, requireSupabaseEnv } from "./env";
import { ATTEND_CLAIM_COOKIE } from "@/lib/data/attendance";
import { isPhoneUserAgent, loginHref, safeNext, signedInHome } from "./home";

/**
 * Обновляет сессию Supabase на каждом запросе (вызывается из proxy.ts).
 * Вошедший пользователь на /login уходит в свой кабинет (или на ?next=),
 * невошедший на /m/attend — на вход с возвратом. Доступ к разделам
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
  const { data } = await supabase.auth.getClaims();
  const { pathname, search, searchParams } = request.nextUrl;

  // Ссылка из QR посещаемости без входа — на вход и потом обратно.
  // Токен в QR живёт секунды, а вход дольше: пока студент не вошёл, меняем
  // свежий токен на одноразовый пропуск (10 мин) в httpOnly-куке браузера.
  if (pathname === "/m/attend" && !data?.claims.sub) {
    const redirect = withCookies(
      NextResponse.redirect(new URL(loginHref(pathname + search), request.url)),
    );
    const token = searchParams.get("t");
    if (token) {
      const { data: claim } = await supabase.rpc("claim_attendance_token", {
        p_token: token,
      });
      if (typeof claim === "string")
        redirect.cookies.set(ATTEND_CLAIM_COOKIE, claim, {
          httpOnly: true,
          sameSite: "lax",
          secure: request.nextUrl.protocol === "https:",
          path: "/m/attend",
          maxAge: 600,
        });
    }
    return redirect;
  }

  if (pathname === "/login") {
    const home = await signedInHome(
      supabase,
      isPhoneUserAgent(request.headers.get("user-agent")),
    );
    if (home) {
      const target = safeNext(searchParams.get("next")) ?? home;
      return withCookies(NextResponse.redirect(new URL(target, request.url)));
    }
  }

  // Возвращать именно этот response: в нём обновлённые куки сессии.
  return response;

  /** Обновлённые куки сессии переносим в ответ-редирект. */
  function withCookies(redirect: NextResponse) {
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }
}
