import { CircleCheck, Clock, TriangleAlert } from "lucide-react";
import { formatClock, type QrMarkResult } from "@/lib/data";

/** «✓ Отмечено: Базы данных, 08:30» — экран сканера и страница /m/attend. */
export function AttendSuccess({ result }: { result: QrMarkResult }) {
  const late = result.status === "late";
  return (
    <div className="flex flex-col items-center px-8 text-center motion-safe:animate-[blk-card-in_400ms_ease-out]">
      <div className="flex size-20 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300 shadow-[0_0_60px_rgba(52,211,153,0.35)]">
        <CircleCheck className="size-10" />
      </div>
      <h2 className="mt-5 text-2xl font-semibold">Отмечено</h2>
      <p className="mt-2 text-base text-[#e4e4e9]">
        {result.subject}, {result.start}
      </p>
      <p className="mt-1 text-sm text-blk-muted">
        {result.group} · {result.slot + 1} пара ·{" "}
        {result.already ? "вы уже были отмечены в" : "в"}{" "}
        {formatClock(result.markedAt)}
      </p>
      {late && (
        <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1 text-xs font-medium text-amber-300">
          <Clock className="size-3.5" />
          Опоздание — больше 15 минут от начала пары
        </span>
      )}
    </div>
  );
}

export function AttendError({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center px-8 text-center motion-safe:animate-[blk-card-in_400ms_ease-out]">
      <div className="flex size-20 items-center justify-center rounded-full bg-[#ff5c8a]/15 text-[#ff8fae]">
        <TriangleAlert className="size-9" />
      </div>
      <h2 className="mt-5 text-xl font-semibold">Не отмечено</h2>
      <p className="mt-2 text-base text-[#e4e4e9]">{message}</p>
    </div>
  );
}
