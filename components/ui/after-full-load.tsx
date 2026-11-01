"use client";

import type { ReactNode } from "react";
import { useDataStatus } from "@/lib/data/provider";
import { TabSkeleton } from "./tab-skeleton";

/**
 * Раздел, которому нужен весь снимок: пока догружаются таблицы после
 * первого экрана (status.partial — у преподавателя тесты и файлы модулей),
 * показывает каркас. Обычно к первому открытию всё уже загружено.
 */
export function AfterFullLoad({
  children,
  fallback = <TabSkeleton />,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const status = useDataStatus();
  if (status.state === "ready" && status.partial) return fallback;
  return children;
}
