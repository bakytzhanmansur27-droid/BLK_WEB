"use client";

import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { createDataApi, type DataApi } from "./api";
import { CURRENT_STUDENT_ID, CURRENT_TEACHER_ID } from "./session";
import {
  createLocalStore,
  localStatus,
  type DataStatus,
  type DataStore,
  type StatusSource,
} from "./store";
import { createSupabaseData } from "./supabase";
import type { Database } from "./types";

type ReadableStore = Pick<
  DataStore,
  "getSnapshot" | "getServerSnapshot" | "subscribe"
>;

type DataContextValue = {
  store: ReadableStore;
  status: StatusSource;
  api: DataApi;
};

const DataContext = createContext<DataContextValue | null>(null);

function createSource(source: DataApi["source"]): DataContextValue {
  if (source === "supabase") return createSupabaseData(createClient);
  const store = createLocalStore();
  return { store, status: localStatus, api: createDataApi(store) };
}

/**
 * Корень слоя данных. source="local" — localStorage (по умолчанию),
 * "supabase" — база Supabase под сессией пользователя. Вложенный провайдер
 * перекрывает внешний: так админка работает с Supabase, а кабинеты — пока нет.
 */
export function DataProvider({
  children,
  source = "local",
}: {
  children: ReactNode;
  source?: DataApi["source"];
}) {
  const [value] = useState(() => createSource(source));
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

function useDataContext() {
  const ctx = useContext(DataContext);
  if (!ctx)
    throw new Error(
      "DataProvider не найден — оберните приложение в <DataProvider>",
    );
  return ctx;
}

/** Функции чтения/записи данных (getStudents, updateStudent, …). */
export function useDataApi(): DataApi {
  return useDataContext().api;
}

/** Реактивный снимок всей базы — компонент перерисуется при любом изменении. */
export function useDatabase(): Database {
  const { store } = useDataContext();
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
}

/** Загрузка / ошибка / нет сессии — для скелетонов и экранов ошибок. */
export function useDataStatus(): DataStatus & { retry: () => void } {
  const { status } = useDataContext();
  const current = useSyncExternalStore(
    status.subscribe,
    status.getStatus,
    status.getServerStatus,
  );
  return { ...current, retry: status.retry };
}

/**
 * Чей кабинет открыт: в Supabase — записи, привязанные к вошедшему
 * пользователю; в localStorage — демо-пользователи из session.ts.
 */
export function useSessionIds(): {
  teacherId: string | null;
  studentId: string | null;
} {
  const { api } = useDataContext();
  const status = useDataStatus();
  if (api.source === "local")
    return { teacherId: CURRENT_TEACHER_ID, studentId: CURRENT_STUDENT_ID };
  const user = status.state === "ready" ? status.user : null;
  return {
    teacherId: user?.teacherId ?? null,
    studentId: user?.studentId ?? null,
  };
}

/**
 * Ключ аккаунта для данных на устройстве (история Blink): в Supabase — id
 * вошедшего пользователя, в демо — демо-пользователь роли. null — сессия
 * ещё не загружена.
 */
export function useAccountKey(role: "teacher" | "student"): string | null {
  const { api } = useDataContext();
  const status = useDataStatus();
  if (api.source === "local")
    return `demo-${role}-${role === "teacher" ? CURRENT_TEACHER_ID : CURRENT_STUDENT_ID}`;
  return status.state === "ready" ? (status.user?.id ?? null) : null;
}

export const useStudents = () => useDatabase().students;
export const useTeachers = () => useDatabase().teachers;
export const useGroups = () => useDatabase().groups;
export const useRooms = () => useDatabase().rooms;
export const useSubjects = () => useDatabase().subjects;
export const useCurriculum = () => useDatabase().curriculum;
export const useLessons = () => useDatabase().lessons;
export const useNotifications = () => useDatabase().notifications;
