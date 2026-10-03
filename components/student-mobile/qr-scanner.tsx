"use client";

import { CameraOff, CircleCheck, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Status =
  | { kind: "starting" }
  | { kind: "scanning"; detector: boolean }
  | { kind: "unavailable"; reason: string }
  | { kind: "error"; message: string }
  | { kind: "success" };

/** Минимальный тип для BarcodeDetector — его нет в стандартных lib.dom. */
type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
};
type BarcodeDetectorCtor = new (opts: {
  formats: string[];
}) => BarcodeDetectorLike;

const PREFIX = "BLK-ATT:";

/** Разбирает код с экрана преподавателя: BLK-ATT:<lessonId>:<group>:<token>. */
function parseAttendanceCode(raw: string, studentGroup: string) {
  if (!raw.startsWith(PREFIX))
    return { ok: false as const, message: "Это не QR посещаемости Blvck.App" };
  const [, , group] = raw.split(":");
  if (group !== studentGroup)
    return {
      ok: false as const,
      message: `Код для группы ${group}, а вы в ${studentGroup}`,
    };
  return { ok: true as const };
}

function initialStatus(): Status {
  if (typeof window === "undefined") return { kind: "starting" };
  if (!window.isSecureContext)
    return {
      kind: "unavailable",
      reason: "Камера доступна только по HTTPS или на localhost",
    };
  if (!navigator.mediaDevices?.getUserMedia)
    return {
      kind: "unavailable",
      reason: "Браузер не поддерживает доступ к камере",
    };
  return { kind: "starting" };
}

export function QrScanner({
  lessonLabel,
  studentGroup,
  onClose,
  onSuccess,
}: {
  lessonLabel: string;
  /** Группа студента — принимаются только коды этой группы */
  studentGroup: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>(initialStatus);
  // Фиксируется при открытии: смена статуса не должна перезапускать/гасить камеру
  const [canUseCamera] = useState(() => initialStatus().kind === "starting");

  // Камера + распознавание; поток останавливается при закрытии
  useEffect(() => {
    if (!canUseCamera) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(async (s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = s;
        await video.play().catch(() => {});

        const Ctor = (
          window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
        ).BarcodeDetector;
        setStatus({ kind: "scanning", detector: Boolean(Ctor) });
        if (!Ctor) return;

        const detector = new Ctor({ formats: ["qr_code"] });
        timer = setInterval(async () => {
          if (video.readyState < 2) return;
          const codes = await detector.detect(video).catch(() => []);
          if (!codes.length) return;
          const parsed = parseAttendanceCode(codes[0].rawValue, studentGroup);
          if (parsed.ok) {
            if (timer) clearInterval(timer);
            setStatus({ kind: "success" });
          } else {
            setStatus({ kind: "error", message: parsed.message });
          }
        }, 350);
      })
      .catch(() => {
        if (!cancelled)
          setStatus({
            kind: "unavailable",
            reason:
              "Нет доступа к камере — разрешите его в настройках браузера",
          });
      });

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [canUseCamera, studentGroup]);

  // Сообщение об ошибке кода гаснет само, сканирование продолжается
  useEffect(() => {
    if (status.kind !== "error") return;
    const t = setTimeout(
      () => setStatus({ kind: "scanning", detector: true }),
      2500,
    );
    return () => clearTimeout(t);
  }, [status]);

  // Успех: вибрация и уведомление родителя (один раз)
  const successHandled = useRef(false);
  useEffect(() => {
    if (status.kind !== "success" || successHandled.current) return;
    successHandled.current = true;
    navigator.vibrate?.(60);
    onSuccess();
  }, [status, onSuccess]);

  const showVideo =
    status.kind === "starting" ||
    status.kind === "scanning" ||
    status.kind === "error";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-blk-text">
      <div className="relative z-10 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <div>
          <div className="text-sm font-medium">Сканер посещаемости</div>
          <div className="text-xs text-blk-muted">{lessonLabel}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть сканер"
          className="rounded-full bg-white/10 p-2.5 backdrop-blur"
        >
          <X className="size-5" />
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        {showVideo && (
          <video
            ref={videoRef}
            playsInline
            muted
            className="absolute inset-0 size-full object-cover"
          />
        )}

        {status.kind === "success" ? (
          <div className="flex flex-col items-center px-8 text-center motion-safe:animate-[blk-card-in_400ms_ease-out]">
            <div className="flex size-20 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300 shadow-[0_0_60px_rgba(52,211,153,0.35)]">
              <CircleCheck className="size-10" />
            </div>
            <h2 className="mt-5 text-2xl font-semibold">Вы отмечены</h2>
            <p className="mt-2 text-sm text-blk-muted">{lessonLabel}</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-8 w-full max-w-xs rounded-2xl bg-blk-accent py-3.5 text-sm font-semibold text-[#1a1014]"
            >
              Готово
            </button>
          </div>
        ) : status.kind === "unavailable" ? (
          <div className="flex flex-col items-center px-8 text-center">
            <div className="flex size-16 items-center justify-center rounded-2xl bg-white/5 text-blk-muted">
              <CameraOff className="size-8" />
            </div>
            <p className="mt-4 text-sm text-[#c9c9cf]">{status.reason}</p>
          </div>
        ) : (
          <>
            {/* Рамка: всё вокруг затемнено тенью */}
            <div className="relative size-64 rounded-3xl shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]">
              {[
                "top-0 left-0 border-t-4 border-l-4 rounded-tl-3xl",
                "top-0 right-0 border-t-4 border-r-4 rounded-tr-3xl",
                "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-3xl",
                "bottom-0 right-0 border-b-4 border-r-4 rounded-br-3xl",
              ].map((c) => (
                <span
                  key={c}
                  className={`absolute size-10 border-blk-accent ${c}`}
                />
              ))}
              <span className="absolute inset-x-4 top-4 h-0.5 rounded-full bg-blk-accent shadow-[0_0_16px_rgba(226,168,184,0.9)] motion-safe:animate-[blk-scan_2.2s_ease-in-out_infinite_alternate]" />
            </div>
            {status.kind === "error" && (
              <div className="absolute bottom-6 mx-6 flex items-center gap-2 rounded-xl bg-[#ff5c8a]/20 px-4 py-3 text-sm text-[#ffb3c7] backdrop-blur">
                <TriangleAlert className="size-4 shrink-0" />
                {status.message}
              </div>
            )}
          </>
        )}
      </div>

      {status.kind !== "success" && (
        <div className="relative z-10 px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
          <p className="text-sm text-[#c9c9cf]">
            {status.kind === "scanning" && !status.detector
              ? "Автораспознавание QR не поддерживается этим браузером"
              : status.kind === "unavailable"
                ? "Можно отметиться в демо-режиме"
                : "Наведите камеру на QR-код на экране преподавателя"}
          </p>
          <button
            type="button"
            onClick={() => setStatus({ kind: "success" })}
            className="mt-3 w-full rounded-2xl border border-white/15 bg-white/5 py-3 text-sm text-[#e4e4e9]"
          >
            Демо: отметиться без сканирования
          </button>
        </div>
      )}
    </div>
  );
}
