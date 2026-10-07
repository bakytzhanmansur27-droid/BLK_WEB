"use client";

import { useEffect } from "react";

const GESTURES = ["gesturestart", "gesturechange", "gestureend"] as const;

/**
 * iOS Safari во вкладке игнорирует user-scalable=no: pinch-zoom гасим
 * через его gesture-события. Двойной тап и pinch в остальных браузерах
 * запрещает touch-action: pan-x pan-y (globals.css, [data-blk-mobile]).
 */
export function ZoomLock() {
  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    for (const type of GESTURES)
      document.addEventListener(type, block, { passive: false });
    return () => {
      for (const type of GESTURES) document.removeEventListener(type, block);
    };
  }, []);
  return null;
}
