import { tr } from "@/lib/i18n";

/**
 * Каркас вкладки веб-кабинета, пока грузится её код (next/dynamic):
 * вкладки монтируются при первом открытии, дальше остаются под `hidden`.
 */
export function TabSkeleton() {
  const block = "rounded-2xl bg-(--blk-surface) motion-safe:animate-pulse";
  return (
    <div
      aria-busy="true"
      className="flex flex-col gap-3 rounded-2xl border border-blk-border bg-blk-card p-6"
    >
      <span className="sr-only" role="status">
        {tr("common.tab_skeleton.zagruzka_razdela")}
      </span>
      <div className={`h-6 w-48 ${block}`} />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={`h-10 ${block}`} />
      ))}
    </div>
  );
}
