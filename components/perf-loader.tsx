"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const PerfPanel = dynamic(() =>
  import("./perf-panel").then((m) => m.PerfPanel),
);

/**
 * Панель замеров входа (#perf): код панели грузится, только если на этой
 * вкладке включён режим — адрес входа с #perf или флаг, поставленный им.
 * Остальным — один флаг в sessionStorage и ничего больше.
 */
export function PerfLoader() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let enabled = window.location.hash === "#perf";
    try {
      enabled ||= sessionStorage.getItem("blk:perf") === "1";
    } catch {
      // Приватный режим — только по #perf
    }
    // Чтение адреса и sessionStorage — после гидратации
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enabled) setOn(true);
  }, []);
  return on ? <PerfPanel /> : null;
}
