import type { ReactNode } from "react";
import { Aurora } from "./glass";

/** Зона стекла на весь раздел. Стили — `import "@/app/glass.css"` в его layout. */
export function GlassZone({ children }: { children: ReactNode }) {
  return (
    <div data-glass className="contents">
      <Aurora />
      {children}
    </div>
  );
}
