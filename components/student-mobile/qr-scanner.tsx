"use client";

import {
  CameraOff,
  Keyboard,
  LoaderCircle,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  normalizeAttendanceCode,
  QR_CODE_ERRORS,
  QR_ERRORS,
  tokenFromScan,
  type QrMarkResult,
} from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { AttendSuccess } from "./attend-result";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Status =
  | { kind: "starting" }
  | { kind: "scanning"; detector: boolean }
  | { kind: "unavailable"; reason: string }
  | { kind: "error"; message: string }
  | { kind: "submitting" }
  | { kind: "success"; result: QrMarkResult };

/** Минимальный тип для BarcodeDetector — его нет в стандартных lib.dom. */
type BarcodeDetectorLike = {
  detect: (source: HTMLCanvasElement) => Promise<{ rawValue: string }[]>;
};
type BarcodeDetectorCtor = new (opts: {
  formats: string[];
}) => BarcodeDetectorLike;

/** Ширина копии кадра для распознавания: показываем HD, разбираем маленькую. */
const DECODE_WIDTH = 640;

/** HD с задней камеры; ideal, а не exact — иначе OverconstrainedError. */
const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: {
    facingMode: "environment",
    width: { ideal: 1920 },
    height: { ideal: 1080 },
    frameRate: { ideal: 30 },
  },
  audio: false,
};

async function openCamera(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
  } catch (e) {
    // Нет разрешения — повтор не поможет; иначе старый браузер не понял ограничения
    if ((e as Error).name === "NotAllowedError") throw e;
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });
  }
}

/** Непрерывная автофокусировка, если камера её умеет (Chrome на Android). */
function enableContinuousFocus(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  const caps = track?.getCapabilities?.() as
    (MediaTrackCapabilities & { focusMode?: string[] }) | undefined;
  if (!caps?.focusMode?.includes("continuous")) return;
  track
    .applyConstraints({
      advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
    })
    .catch(() => {});
}

/**
 * Распознаватель кадра: BarcodeDetector, иначе jsQR (iOS Safari, Firefox).
 * Оба разбирают уменьшенную копию кадра на canvas — HD-кадр целиком
 * тормозит на слабых телефонах.
 */
async function createDecoder(): Promise<
  (video: HTMLVideoElement) => Promise<string | null>
> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error(tr("student.qr_scanner.canvas_2d_nedostupen"));
  const draw = (video: HTMLVideoElement) => {
    if (!video.videoWidth) return false;
    const scale = Math.min(1, DECODE_WIDTH / video.videoWidth);
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    // Присваивание размера очищает canvas — только при смене (поворот экрана)
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    return true;
  };

  const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
    .BarcodeDetector;
  if (Ctor) {
    const detector = new Ctor({ formats: ["qr_code"] });
    return async (video) => {
      if (!draw(video)) return null;
      return (
        (await detector.detect(canvas).catch(() => []))[0]?.rawValue ?? null
      );
    };
  }
  const jsQR = (await import("jsqr")).default;
  return async (video) => {
    if (!draw(video)) return null;
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return (
      jsQR(image.data, image.width, image.height, {
        inversionAttempts: "dontInvert",
      })?.data ?? null
    );
  };
}

function initialStatus(): Status {
  if (typeof window === "undefined") return { kind: "starting" };
  if (!window.isSecureContext)
    return {
      kind: "unavailable",
      reason: tr("student.qr_scanner.kamera_dostupna_tolko_po_https"),
    };
  if (!navigator.mediaDevices?.getUserMedia)
    return {
      kind: "unavailable",
      reason: tr("student.qr_scanner.brauzer_ne_podderzhivaet_dostup_k"),
    };
  return { kind: "starting" };
}

/**
 * Сканер QR посещаемости: камера → токен из ссылки …/m/attend?t=… →
 * отметка на сервере (mark_attendance_qr). Ответ — на этом же экране.
 * Запасной вариант — 6-значный код под QR (mark_attendance_code).
 */
export function QrScanner({
  onClose,
  onMarked,
  onHome,
}: {
  onClose: () => void;
  onMarked: (result: QrMarkResult) => void;
  /** «На главную» после отметки */
  onHome: () => void;
}) {
  const api = useDataApi();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>(initialStatus);
  // Фиксируется при открытии: смена статуса не должна перезапускать/гасить камеру
  const [canUseCamera] = useState(() => initialStatus().kind === "starting");
  /** Пока идёт отправка или показан результат — кадры не разбираем */
  const busyRef = useRef(false);
  const lastRawRef = useRef("");
  // Запасной код с экрана преподавателя (mark_attendance_code)
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    const normalized = normalizeAttendanceCode(code);
    if (!normalized) {
      setCodeError(QR_CODE_ERRORS.format);
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setCodeBusy(true);
    setCodeError(null);
    try {
      const result = await api.markAttendanceByCode(normalized);
      navigator.vibrate?.(60);
      setStatus({ kind: "success", result });
      onMarked(result);
    } catch (err) {
      navigator.vibrate?.([40, 60, 40]);
      setCodeError((err as Error).message);
      busyRef.current = false;
    } finally {
      setCodeBusy(false);
    }
  }

  const handleCode = useEffectEvent(async (raw: string) => {
    if (busyRef.current || raw === lastRawRef.current) return;
    lastRawRef.current = raw;
    busyRef.current = true;
    const token = tokenFromScan(raw);
    if (!token) {
      setStatus({ kind: "error", message: QR_ERRORS.notQr });
      return;
    }
    setStatus({ kind: "submitting" });
    try {
      const result = await api.markAttendanceByQr(token);
      navigator.vibrate?.(60);
      setStatus({ kind: "success", result });
      onMarked(result);
    } catch (e) {
      navigator.vibrate?.([40, 60, 40]);
      setStatus({ kind: "error", message: (e as Error).message });
    }
  });

  // Камера + распознавание; поток останавливается при закрытии
  useEffect(() => {
    if (!canUseCamera) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    openCamera()
      .then(async (s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        enableContinuousFocus(s);
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = s;
        await video.play().catch(() => {});
        const decode = await createDecoder().catch(() => null);
        if (cancelled) return;
        setStatus({ kind: "scanning", detector: Boolean(decode) });
        if (!decode) return;
        timer = setInterval(async () => {
          if (busyRef.current || video.readyState < 2) return;
          const raw = await decode(video);
          if (raw) void handleCode(raw);
        }, 300);
      })
      .catch(() => {
        if (!cancelled)
          setStatus({
            kind: "unavailable",
            reason:
              tr("student.qr_scanner.net_dostupa_k_kamere_razreshite"),
          });
      });

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [canUseCamera]);

  // Ошибка гаснет сама, сканирование продолжается (тот же код можно снова)
  useEffect(() => {
    if (status.kind !== "error") return;
    const t = setTimeout(() => {
      busyRef.current = false;
      lastRawRef.current = "";
      setStatus({ kind: "scanning", detector: true });
    }, 2500);
    return () => clearTimeout(t);
  }, [status]);

  const showVideo = status.kind !== "unavailable" && status.kind !== "success";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-blk-text">
      <div className="relative z-10 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <div>
          <div className="text-sm font-medium">{tr("student.qr_scanner.skaner_poseschaemosti")}</div>
          <div className="text-sm text-blk-muted">
            {tr("student.qr_scanner.qr_s_ekrana_prepodavatelya")}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr("student.qr_scanner.zakryt_skaner")}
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
          <div className="flex w-full flex-col items-center">
            <AttendSuccess result={status.result} />
            <button
              type="button"
              onClick={onHome}
              className="mt-8 w-full max-w-xs rounded-2xl bg-blk-accent py-3.5 text-sm font-semibold text-(--blk-on-accent)"
            >
              {tr("student.attend_view.na_glavnuyu")}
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
              {status.kind === "submitting" ? (
                <span className="absolute inset-0 flex items-center justify-center">
                  <LoaderCircle className="size-10 animate-spin text-blk-accent" />
                </span>
              ) : (
                <span className="absolute inset-x-4 top-4 h-0.5 rounded-full bg-blk-accent shadow-[0_0_16px_color-mix(in_srgb,var(--color-blk-accent)_90%,transparent)] motion-safe:animate-[blk-scan_2.2s_ease-in-out_infinite_alternate]" />
              )}
            </div>
            {status.kind === "error" && (
              <div
                data-selectable
                role="alert"
                className="absolute bottom-6 mx-6 flex items-center gap-2 rounded-xl bg-[#ff5c8a]/20 px-4 py-3 text-sm text-[#ffb3c7] backdrop-blur"
              >
                <TriangleAlert className="size-4 shrink-0" />
                {status.message}
              </div>
            )}
          </>
        )}
      </div>

      {status.kind !== "success" && codeOpen && (
        <form
          onSubmit={submitCode}
          className="relative z-10 px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        >
          <label
            htmlFor="attend-code"
            className="block text-center text-sm text-[#c9c9cf]"
          >
            {tr("student.qr_scanner.6_cifr_pod_qr_na")}
          </label>
          <div className="mt-3 flex gap-2">
            <input
              id="attend-code"
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]*"
              maxLength={7}
              placeholder="000 000"
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/[^0-9 ]/g, ""));
                setCodeError(null);
              }}
              aria-invalid={codeError !== null}
              aria-describedby={codeError ? "attend-code-error" : undefined}
              className="min-w-0 flex-1 rounded-xl border border-blk-border bg-(--blk-surface) px-4 py-3 text-center font-mono text-2xl tracking-[0.3em] tabular-nums outline-none placeholder:text-blk-muted/50 focus:border-blk-accent/60"
            />
            <button
              type="submit"
              disabled={codeBusy}
              className="flex items-center justify-center rounded-xl bg-blk-accent px-5 text-sm font-semibold text-(--blk-on-accent) disabled:opacity-60"
            >
              {codeBusy ? (
                <LoaderCircle className="size-5 animate-spin" />
              ) : (
                tr("student.qr_scanner.otmetitsya")
              )}
            </button>
          </div>
          {codeError && (
            <p
              id="attend-code-error"
              role="alert"
              className="mt-2 flex items-center gap-1.5 text-sm text-[#ff8fae]"
            >
              <TriangleAlert className="size-4 shrink-0" />
              {codeError}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setCodeOpen(false);
              setCodeError(null);
            }}
            className="mt-3 w-full py-1.5 text-center text-sm text-blk-muted"
          >
            {tr("student.qr_scanner.skanirovat_qr")}
          </button>
        </form>
      )}

      {status.kind !== "success" && !codeOpen && (
        <div className="relative z-10 px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
          <p className="text-sm text-[#c9c9cf]">
            {valueLabel(status.kind === "submitting"
              ? tr("student.qr_scanner.otmechaem")
              : status.kind === "scanning" && !status.detector
                ? tr("student.qr_scanner.avtoraspoznavanie_nedostupno_otskaniruyt")
                : status.kind === "unavailable"
                  ? tr("student.qr_scanner.otskaniruyte_qr_obychnoy_kameroy_telefon")
                  : tr("student.qr_scanner.navedite_kameru_na_qr_kod"))}
          </p>
          <button
            type="button"
            onClick={() => setCodeOpen(true)}
            disabled={status.kind === "submitting"}
            className="mx-auto mt-3 flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-medium backdrop-blur disabled:opacity-50"
          >
            <Keyboard className="size-4" />
            {tr("student.qr_scanner.vvesti_kod_vruchnuyu")}
          </button>
        </div>
      )}
    </div>
  );
}
