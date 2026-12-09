"use client";

import {
  CircleCheck,
  Clock,
  LoaderCircle,
  MapPin,
  Maximize,
  Minimize,
  QrCode,
  Users,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { statusTone } from "@/components/ui/attendance-tone";
import {
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUSES,
  attendanceFor,
  attendanceStatus,
  attendUrl,
  isPresentStatus,
  QR_ROTATE_SEC,
  type AttendanceSession,
  type AttendanceToken,
  formatClock,
  formatRoom,
  slots,
  type AttendanceStatus,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { useWakeLock } from "@/components/ui/use-wake-lock";
import type { TodayLesson } from "./data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";
import { BRAND } from "@/lib/data/institution";

const noop = () => () => {};
const RING_R = 16;
const RING_C = 2 * Math.PI * RING_R;

const LOGO_SRC = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' rx='14' fill='#0a0a0c'/><text x='29' y='40' font-family='Arial,Helvetica,sans-serif' font-weight='700' font-size='19' text-anchor='middle' fill='#f3f3f5'>BLK</text><circle cx='53' cy='37.8' r='2.3' fill='${BRAND.accent}'/></svg>`,
)}`;

type Student = { id: string; name: string };

/**
 * Полноэкранная отметка по QR: открывает (или продолжает) сессию в базе,
 * каждые QR_ROTATE_SEC секунд берёт новый подписанный токен. Отметки
 * студентов приходят через Realtime. «Свернуть» оставляет сессию открытой,
 * «Завершить» закрывает её — не отметившиеся получают «Отсутствовал».
 * В конце пары сессия закрывается сама (в базе — тоже), экран закрывается.
 */
export function AttendanceQrScreen({
  lesson,
  students,
  onClose,
  onFinished,
}: {
  lesson: TodayLesson;
  students: Student[];
  onClose: () => void;
  onFinished: () => void;
}) {
  const api = useDataApi();
  const db = useDatabase();
  // Обратный отсчёт до смены кода — посекундно (useNow тикает раз в 30 с)
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [token, setToken] = useState<AttendanceToken | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  // На iPhone Fullscreen API нет — кнопку не показываем
  const canFullscreen = useSyncExternalStore(
    noop,
    () => document.fullscreenEnabled,
    () => false,
  );
  const lessonGroup = lesson.group;
  // Пока открыт QR, экран не гаснет (проектор, телефон на столе)
  useWakeLock();

  // Открыть сессию (повторное открытие продолжает уже открытую)
  useEffect(() => {
    let active = true;
    api.openAttendanceSession(lesson.id).then(
      (s) => active && setSession(s),
      (e: Error) => {
        if (!active) return;
        toast.error(
          tr("teacher.attendance_qr_screen.otmetku_ne_udalos_nachat"),
          { description: e.message },
        );
        onClose();
      },
    );
    return () => {
      active = false;
    };
  }, [api, lesson.id, onClose]);

  // Токен: сразу и затем к моменту смены окна
  useEffect(() => {
    if (!session) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const endsAt = new Date(session.endsAt).getTime();
    const load = () => {
      // Пара закончилась — дальше сессию закрывает таймер ниже
      if (Date.now() >= endsAt) return;
      return api.getAttendanceToken(session.id).then(
        (t) => {
          if (!active) return;
          setToken(t);
          const wait = new Date(t.expiresAt).getTime() - Date.now() + 150;
          timer = setTimeout(load, Math.max(1000, wait));
        },
        (e: Error) => {
          if (!active || Date.now() >= endsAt) return;
          toast.error(tr("teacher.attendance_qr_screen.qr_ne_obnovilsya"), {
            description: e.message,
          });
          timer = setTimeout(load, 3000);
        },
      );
    };
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, session]);

  const finish = useCallback(async () => {
    if (!session) return;
    setFinishing(true);
    try {
      const sum = await api.closeAttendanceSession(session.id);
      toast.success(
        sum.autoClosed
          ? tr("common.value.1wgsl61")
          : tr("teacher.attendance_qr_screen.otmetka_zavershena"),
        {
          description: tr(
            "teacher.attendance_qr_screen.prisutstvovali_otsutstvovali",
            {
              lessonGroup,
              present: sum.present,
              value: sum.late
                ? tr("teacher.attendance_qr_screen.opozdali", {
                    late: sum.late,
                  })
                : "",
              absent: sum.absent,
              value2: sum.excused
                ? tr("teacher.attendance_qr_screen.uvazh", {
                    excused: sum.excused,
                  })
                : "",
            },
          ),
        },
      );
      onFinished();
    } catch (e) {
      setFinishing(false);
      toast.error(tr("teacher.attendance_qr_screen.otmetka_ne_zavershena"), {
        description: (e as Error).message,
      });
    }
  }, [api, session, lessonGroup, onFinished]);

  // Конец пары: сессия закрывается сама (в базе — тоже), показываем итог
  useEffect(() => {
    if (!session) return;
    const wait = new Date(session.endsAt).getTime() - Date.now();
    const timer = setTimeout(() => void finish(), Math.max(0, wait) + 500);
    return () => clearTimeout(timer);
  }, [session, finish]);

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      if (document.fullscreenElement) void document.exitFullscreen();
    };
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }

  const records = session ? attendanceFor(db, lesson.id, session.date) : [];
  const byStudent = new Map(records.map((r) => [r.studentId, r]));
  const marked = students
    .filter((s) => {
      const r = byStudent.get(s.id);
      return r && isPresentStatus(attendanceStatus(r));
    })
    .sort((a, b) =>
      byStudent
        .get(b.id)!
        .markedAt.localeCompare(byStudent.get(a.id)!.markedAt),
    );
  const others = students.filter((s) => !marked.includes(s));
  const percent = students.length ? (marked.length / students.length) * 100 : 0;
  const slot = slots()[lesson.slot];
  const secondsLeft =
    token && now !== null
      ? Math.max(
          0,
          Math.min(
            QR_ROTATE_SEC,
            Math.ceil((new Date(token.expiresAt).getTime() - now) / 1000),
          ),
        )
      : QR_ROTATE_SEC;

  async function setStatus(studentId: string, status: AttendanceStatus) {
    if (!session) return;
    const score = byStudent.get(studentId)?.score;
    try {
      await api.saveAttendance(lesson.id, session.date, [
        {
          studentId,
          status,
          score: isPresentStatus(status) ? score : undefined,
        },
      ]);
    } catch (e) {
      toast.error(tr("teacher.attendance_qr_screen.status_ne_izmenen"), {
        description: (e as Error).message,
      });
    }
  }

  function row(s: Student) {
    const r = byStudent.get(s.id);
    const status = r ? attendanceStatus(r) : null;
    return (
      <li
        key={s.id}
        className="flex items-center gap-3 rounded-xl border border-blk-border bg-(--blk-surface) px-3 py-2"
      >
        <Avatar seed={s.id} name={s.name} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{s.name}</div>
          <div className="flex items-center gap-1 text-xs text-blk-muted tabular-nums">
            {r ? (
              <>
                {r.method === "qr" && <QrCode className="size-3" />}
                {formatClock(r.markedAt)}
                {r.method === "manual" &&
                  tr("teacher.attendance_qr_screen.vruchnuyu")}
              </>
            ) : (
              tr("teacher.attendance_qr_screen.ozhidaem")
            )}
          </div>
        </div>
        <select
          aria-label={tr("teacher.attendance_qr_screen.status", {
            name: s.name,
          })}
          value={status ?? ""}
          onChange={(e) =>
            void setStatus(s.id, e.target.value as AttendanceStatus)
          }
          className={`max-w-32 shrink-0 rounded-lg border-0 px-2 py-1 text-xs outline-none ${
            status
              ? statusTone[status]
              : "bg-(--blk-surface-deep) text-blk-muted"
          }`}
        >
          {!status && <option value="">—</option>}
          {ATTENDANCE_STATUSES.map((v) => (
            <option key={v} value={v}>
              {ATTENDANCE_STATUS_LABEL[v]}
            </option>
          ))}
        </select>
      </li>
    );
  }

  return (
    <Modal
      title={tr("teacher.attendance_qr_screen.otmetka_poseschaemosti", {
        group: lesson.group,
      })}
      onClose={onClose}
      size="full"
      closeOnBackdrop={false}
    >
      <div className="grid min-h-[calc(100dvh-65px)] gap-6 p-6 max-sm:p-4 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] lg:grid-cols-[minmax(0,1.3fr)_minmax(320px,1fr)]">
        {/* QR */}
        <div className="flex flex-col items-center justify-center">
          <div className="text-center">
            <div className="text-2xl font-semibold tracking-tight">
              {lesson.subject}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-blk-muted">
              <span className="flex items-center gap-1.5">
                <Users className="size-4 text-blk-accent" />
                {lesson.group} · {valueLabel(lesson.type)}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="size-4 text-blk-accent" />
                {tr("teacher.current_lesson.para", {
                  value: lesson.slot + 1,
                  start: slot.start,
                  end: slot.end,
                })}
              </span>
              <span className="flex items-center gap-1.5">
                <MapPin className="size-4 text-blk-accent" />
                {formatRoom(lesson.room)}
              </span>
            </div>
          </div>

          <div className="blk-glow mt-6 rounded-3xl bg-white p-5 max-sm:p-3">
            {token ? (
              <div
                key={token.token}
                className="motion-safe:animate-[blk-fade-in_400ms_ease-out]"
              >
                <QRCodeSVG
                  value={attendUrl(token.token)}
                  size={480}
                  level="M"
                  bgColor="#ffffff"
                  fgColor="#0a0a0c"
                  imageSettings={{
                    src: LOGO_SRC,
                    height: 72,
                    width: 72,
                    excavate: true,
                  }}
                  className="size-[min(56vh,44vw)] max-lg:size-[min(78vw,54vh)]"
                />
              </div>
            ) : (
              <div className="flex size-[min(56vh,44vw)] items-center justify-center text-[#0a0a0c] max-lg:size-[min(78vw,54vh)]">
                <LoaderCircle className="size-10 animate-spin" />
              </div>
            )}
          </div>
          {/* Запасной код — если у студента не сканирует камера */}
          <div className="mt-4 text-center">
            <div className="text-xs text-blk-muted">
              {tr(
                "teacher.attendance_qr_screen.ne_skaniruetsya_kod_dlya_vvoda",
              )}
            </div>
            <div className="mt-1 font-mono text-4xl font-semibold tracking-[0.2em] tabular-nums">
              {token ? (
                <span
                  key={token.code}
                  className="inline-block motion-safe:animate-[blk-fade-in_400ms_ease-out]"
                >
                  {token.code.slice(0, 3)}
                  <span className="text-blk-accent"> </span>
                  {token.code.slice(3)}
                </span>
              ) : (
                <span className="text-blk-muted">··· ···</span>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3 rounded-full border border-blk-border bg-(--blk-surface) py-1.5 pr-4 pl-1.5">
            <svg viewBox="0 0 40 40" className="size-9 -rotate-90" aria-hidden>
              <circle
                cx="20"
                cy="20"
                r={RING_R}
                fill="none"
                stroke="#26262c"
                strokeWidth="4"
              />
              <circle
                cx="20"
                cy="20"
                r={RING_R}
                fill="none"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={RING_C}
                strokeDashoffset={RING_C * (1 - secondsLeft / QR_ROTATE_SEC)}
                className="stroke-blk-accent transition-[stroke-dashoffset] duration-1000 ease-linear"
              />
            </svg>
            <div className="text-xs">
              <div className="text-[#e4e4e9]">
                {tr("teacher.attendance_qr_screen.kod_obnovitsya_cherez")}{" "}
                <span className="font-semibold text-blk-accent tabular-nums">
                  {tr("teacher.attendance_qr_screen.sek", { secondsLeft })}
                </span>
              </div>
              <div className="text-xs text-blk-muted">
                {tr(
                  "teacher.attendance_qr_screen.otskaniruyte_kameroy_telefona_ili_v",
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Live */}
        <div className="flex min-w-0 flex-col">
          <div className="rounded-2xl border border-blk-border bg-(--blk-surface) p-5">
            <div className="text-sm text-blk-muted">
              {tr("teacher.attendance_qr_screen.otmetilis")}
            </div>
            <div className="mt-1 text-5xl font-semibold tabular-nums">
              {marked.length}
              <span className="text-2xl font-normal text-blk-muted">
                {" "}
                {tr("teacher.attendance_qr_screen.iz", {
                  count: students.length,
                })}
              </span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-(--blk-track)">
              <div
                className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent transition-[width] duration-500"
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-xs text-blk-muted">
              {others.length === 0 ? (
                <>
                  <CircleCheck className="size-3.5 text-emerald-300" />
                  {tr("teacher.attendance_qr_screen.vse_studenty_otmetilis")}
                </>
              ) : (
                <>
                  <span className="relative flex size-2">
                    <span className="absolute inset-0 animate-ping rounded-full bg-blk-accent opacity-75" />
                    <span className="relative size-2 rounded-full bg-blk-accent" />
                  </span>
                  {tr(
                    "teacher.attendance_qr_screen.ozhidaem_skanirovaniya_pozzhe_15_min",
                    { start: slot.start, end: slot.end },
                  )}
                </>
              )}
            </div>
          </div>

          <ul className="mt-4 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1 lg:max-h-[calc(100dvh-360px)]">
            {marked.map(row)}
            {others.length > 0 && marked.length > 0 && (
              <li className="px-1 pt-2 text-xs text-blk-muted">
                {tr("teacher.attendance_qr_screen.esche_ne_otmetilis", {
                  count: others.length,
                })}
              </li>
            )}
            {others.map(row)}
          </ul>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-blk-border pt-4">
            {canFullscreen && (
              <button
                type="button"
                onClick={toggleFullscreen}
                className={secondaryButtonClass}
              >
                {fullscreen ? (
                  <Minimize className="size-4" />
                ) : (
                  <Maximize className="size-4" />
                )}
                {valueLabel(
                  fullscreen
                    ? tr("teacher.attendance_qr_screen.obychnyy_rezhim")
                    : tr("teacher.attendance_qr_screen.na_ves_ekran"),
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className={secondaryButtonClass}
            >
              {tr("teacher.attendance_qr_screen.svernut")}
            </button>
            <button
              type="button"
              onClick={() => void finish()}
              disabled={!session || finishing}
              className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {finishing ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <CircleCheck className="size-4" />
              )}
              {tr("teacher.attendance_qr_screen.zavershit")}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
