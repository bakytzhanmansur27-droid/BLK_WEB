"use client";

import {
  CloudOff,
  LockKeyhole,
  LogIn,
  LogOut,
  RotateCcw,
  ShieldAlert,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import type { SessionUser } from "@/lib/data/store";
import { useDataApi, useDataStatus } from "@/lib/data/provider";
import { useSignOut } from "@/components/ui/use-sign-out";
import { loginHref } from "@/lib/supabase/home";

type Role = Exclude<SessionUser["role"], "developer">;

const ROLE_LABEL: Record<SessionUser["role"], string> = {
  admin: "администратор",
  teacher: "преподаватель",
  student: "студент",
  developer: "разработчик платформы",
};

const AREA: Record<Role, { signIn: string; denied: string }> = {
  admin: {
    signIn: "Войдите как администратор",
    denied: "Раздел доступен только администраторам.",
  },
  teacher: {
    signIn: "Войдите как преподаватель",
    denied: "Кабинет доступен только преподавателям.",
  },
  student: {
    signIn: "Войдите как студент",
    denied: "Кабинет доступен только студентам.",
  },
};

/** У пользователя есть роль и привязанная запись для этого раздела. */
function allowed(user: SessionUser | null, role: Role) {
  if (!user || user.role !== role) return false;
  if (role === "teacher") return user.teacherId !== null;
  if (role === "student") return user.studentId !== null;
  return true;
}

/**
 * Раздел, доступный одной роли. С Supabase показывает загрузку, ошибку,
 * вход или «нет доступа»; на локальных демо-данных пропускает всех.
 */
export function RoleGate({
  role,
  children,
}: {
  role: Role;
  children: ReactNode;
}) {
  const api = useDataApi();
  const status = useDataStatus();
  if (api.source === "local") return children;
  const area = AREA[role];

  switch (status.state) {
    case "loading":
      return <LoadingSkeleton />;
    case "error":
      return (
        <GateMessage
          icon={CloudOff}
          tone="danger"
          title="Не удалось загрузить данные"
          text={status.message}
        >
          <button
            type="button"
            onClick={status.retry}
            className={primaryButtonClass}
          >
            <RotateCcw className="size-4" />
            Повторить
          </button>
        </GateMessage>
      );
    case "signed-out":
      return (
        <GateMessage
          icon={LockKeyhole}
          title={area.signIn}
          text="Данные хранятся в Supabase и доступны только после входа."
        >
          <button
            type="button"
            onClick={() =>
              window.location.assign(
                loginHref(window.location.pathname + window.location.search),
              )
            }
            className={primaryButtonClass}
          >
            <LogIn className="size-4" />
            Войти
          </button>
        </GateMessage>
      );
    case "ready": {
      const user = status.user;
      if (allowed(user, role)) return children;
      // Роль совпала, но запись преподавателя/студента не привязана
      const unlinked = user?.role === role;
      return (
        <GateMessage
          icon={ShieldAlert}
          tone="danger"
          title="Нет доступа"
          text={
            unlinked
              ? `${user?.email}: учётная запись не привязана к записи ${
                  role === "teacher" ? "преподавателя" : "студента"
                }. Email должен совпадать с указанным в базе.`
              : `${user?.email ?? "Эта учётная запись"} — ${
                  ROLE_LABEL[user?.role ?? "student"]
                }. ${area.denied}`
          }
        >
          <SignOutButton />
        </GateMessage>
      );
    }
  }
}

function SignOutButton() {
  const { signOut, pending } = useSignOut();

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={pending}
      className={`${secondaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
    >
      <LogOut className="size-4" />
      Выйти и сменить аккаунт
    </button>
  );
}

function GateMessage({
  icon: Icon,
  title,
  text,
  tone = "accent",
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  tone?: "accent" | "danger";
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-screen min-w-0 flex-1 items-center justify-center bg-blk-bg px-6 py-7 text-blk-text sm:px-8">
      <div
        role={tone === "danger" ? "alert" : "status"}
        className="flex w-full max-w-md flex-col items-center rounded-2xl border border-blk-border bg-blk-card px-8 py-10 text-center motion-safe:animate-[blk-fade-in_0.3s_ease-out]"
      >
        <div
          className={`flex size-12 items-center justify-center rounded-xl ${
            tone === "danger"
              ? "bg-[#ff5c8a]/10 text-[#ff8fae]"
              : "bg-blk-accent/10 text-blk-accent"
          }`}
        >
          <Icon className="size-6" />
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-blk-muted">{text}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {children}
        </div>
      </div>
    </main>
  );
}

/** Каркас страницы админки: заголовок, три карточки, основной блок. */
function LoadingSkeleton() {
  const block = "rounded-2xl bg-[#17171b] motion-safe:animate-pulse";
  return (
    <main
      aria-busy="true"
      className="flex min-h-screen min-w-0 flex-1 flex-col bg-blk-bg px-6 py-7 text-blk-text sm:px-8"
    >
      <span className="sr-only" role="status">
        Загрузка данных…
      </span>
      <div className={`h-11 w-full max-w-[520px] rounded-xl ${block}`} />
      <div className={`mt-6 h-9 w-72 ${block}`} />
      <div className={`mt-3 h-4 w-96 max-w-full ${block}`} />
      <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-[104px] rounded-2xl border border-blk-border bg-blk-card"
          >
            <div className={`mx-6 mt-5 h-4 w-32 ${block}`} />
            <div className={`mx-6 mt-4 h-8 w-16 ${block}`} />
          </div>
        ))}
      </div>
      <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-blk-border bg-blk-card p-6">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className={`h-10 ${block}`} />
        ))}
      </div>
    </main>
  );
}
