"use client";

import { useEffect, useState } from "react";

/** Значение с задержкой: поиск уходит на сервер, когда ввод остановился. */
export function useDebounced<T>(value: T, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
