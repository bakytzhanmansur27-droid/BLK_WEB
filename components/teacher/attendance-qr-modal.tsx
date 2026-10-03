"use client";

import { CircleCheck, Clock, MapPin, ScanLine, Users } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useEffectEvent, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { formatRoom, SLOTS } from "@/lib/data";
import type { TodayLesson } from "./data";

/** Как часто меняется токен в QR — скриншот кода быстро становится недействительным. */
const ROTATE_SEC = 15;
const RING_R = 16;
const RING_C = 2 * Math.PI * RING_R;

const LOGO_SRC = `data:image/svg+xml;utf8,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' rx='14' fill='#0a0a0c'/><text x='31' y='40' font-family='Arial,Helvetica,sans-serif' font-weight='700' font-size='19' text-anchor='middle' fill='#f3f3f5'>BLK<tspan fill='#e2a8b8'>.</tspan></text></svg>",
)}`;

type Student = { id: string; name: string };
type Scan = { student: Student; time: string };

function newToken() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export function AttendanceQrModal({
  lesson,
  students,
  presentIds,
  onScan,
  onClose,
  onFinish,
}: {
  lesson: TodayLesson;
  students: Student[];
  presentIds: string[];
  onScan: (studentId: string) => void;
  onClose: () => void;
  onFinish: () => void;
}) {
  const [{ token, secondsLeft }, setRotation] = useState(() => ({
    token: newToken(),
    secondsLeft: ROTATE_SEC,
  }));
  const [scans, setScans] = useState<Scan[]>([]);

  // Обратный отсчет и ротация токена
  useEffect(() => {
    const id = setInterval(() => {
      setRotation((r) =>
        r.secondsLeft > 1
          ? { ...r, secondsLeft: r.secondsLeft - 1 }
          : { token: newToken(), secondsLeft: ROTATE_SEC },
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Демо: студенты «сканируют» код через случайные интервалы
  const waiting = students.filter((s) => !presentIds.includes(s.id));
  const waitingKey = waiting.map((s) => s.id).join(",");
  const scanRandomStudent = useEffectEvent(() => {
    if (waiting.length === 0) return;
    const student = waiting[Math.floor(Math.random() * waiting.length)];
    const time = new Date().toLocaleTimeString("ru-RU");
    setScans((prev) => [{ student, time }, ...prev]);
    onScan(student.id);
  });
  // Следующее «сканирование» планируется каждый раз, когда меняется список ожидающих
  useEffect(() => {
    if (!waitingKey) return;
    const t = setTimeout(scanRandomStudent, 1200 + Math.random() * 2300);
    return () => clearTimeout(t);
  }, [waitingKey]);

  const present = students.length - waiting.length;
  const percent = students.length ? (present / students.length) * 100 : 0;
  const slot = SLOTS[lesson.slot];
  const done = waiting.length === 0;

  return (
    <Modal title="Быстрая отметка по QR" onClose={onClose} size="lg">
      <div className="grid gap-6 px-6 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* QR */}
        <div className="flex flex-col items-center">
          <div className="w-full rounded-xl border border-blk-border bg-[#17171b] px-4 py-3 text-center">
            <div className="text-sm font-medium">{lesson.subject}</div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-blk-muted">
              <span className="flex items-center gap-1">
                <Users className="size-3.5 text-blk-accent" />
                {lesson.group} · {lesson.type}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="size-3.5 text-blk-accent" />
                {lesson.slot + 1} пара · {slot.start}–{slot.end}
              </span>
              <span className="flex items-center gap-1">
                <MapPin className="size-3.5 text-blk-accent" />
                {formatRoom(lesson.room)}
              </span>
            </div>
          </div>

          <div className="blk-glow mt-5 rounded-3xl bg-white p-4">
            <div
              key={token}
              className="motion-safe:animate-[blk-fade-in_400ms_ease-out]"
            >
              <QRCodeSVG
                value={`BLK-ATT:${lesson.id}:${lesson.group}:${token}`}
                size={236}
                level="H"
                bgColor="#ffffff"
                fgColor="#0a0a0c"
                imageSettings={{
                  src: LOGO_SRC,
                  height: 52,
                  width: 52,
                  excavate: true,
                }}
              />
            </div>
          </div>
          <div className="mt-3 text-sm font-semibold tracking-tight">
            Blvck.App<span className="text-blk-accent">.com</span>
          </div>

          <div className="mt-4 flex items-center gap-3 rounded-full border border-blk-border bg-[#17171b] py-1.5 pr-4 pl-1.5">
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
                stroke="#e2a8b8"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={RING_C}
                strokeDashoffset={RING_C * (1 - secondsLeft / ROTATE_SEC)}
                className="transition-[stroke-dashoffset] duration-1000 ease-linear"
              />
            </svg>
            <div className="text-xs">
              <div className="text-[#e4e4e9]">
                Код обновится через{" "}
                <span className="font-semibold text-blk-accent tabular-nums">
                  {secondsLeft} сек
                </span>
              </div>
              <div className="font-mono text-[10px] text-blk-muted">
                Токен #{token} · защита от скриншотов
              </div>
            </div>
          </div>
        </div>

        {/* Live stats */}
        <div className="flex min-w-0 flex-col">
          <div className="rounded-xl border border-blk-border bg-[#17171b] p-4">
            <div className="text-xs text-blk-muted">Отметилось</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums">
              {present}
              <span className="text-lg font-normal text-blk-muted">
                {" "}
                / {students.length} студентов
              </span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#26262c]">
              <div
                className="h-full rounded-full bg-linear-to-r from-[#9c7c88] to-blk-accent transition-[width] duration-500"
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-xs text-blk-muted">
              {done ? (
                <>
                  <CircleCheck className="size-3.5 text-emerald-300" />
                  Все студенты отметились
                </>
              ) : (
                <>
                  <span className="relative flex size-2">
                    <span className="absolute inset-0 animate-ping rounded-full bg-blk-accent opacity-75" />
                    <span className="relative size-2 rounded-full bg-blk-accent" />
                  </span>
                  Ожидаем сканирования · осталось {waiting.length}
                </>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 text-sm font-medium">
            <ScanLine className="size-4 text-blk-accent" />
            Последние отметки
          </div>
          <ul className="mt-2 flex max-h-[300px] flex-col gap-2 overflow-y-auto pr-1">
            {scans.map(({ student, time }) => (
              <li
                key={student.id}
                className="flex items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3 py-2.5 motion-safe:animate-[blk-rise_400ms_ease-out]"
              >
                <Avatar seed={student.id} name={student.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {student.name}
                  </div>
                  <div className="text-xs text-blk-muted tabular-nums">
                    {time}
                  </div>
                </div>
                <CircleCheck className="size-4 shrink-0 text-emerald-300" />
              </li>
            ))}
            {scans.length === 0 && (
              <li className="rounded-xl border border-dashed border-blk-border px-4 py-8 text-center text-sm text-blk-muted">
                Покажите код на проекторе — отметки появятся здесь
              </li>
            )}
          </ul>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-blk-border px-6 py-4">
        <span className="text-xs text-blk-muted">
          Отметки сразу попадают в журнал пары
        </span>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Свернуть
          </button>
          <button
            type="button"
            onClick={onFinish}
            className={primaryButtonClass}
          >
            <CircleCheck className="size-4" />
            Завершить отметку
          </button>
        </div>
      </div>
    </Modal>
  );
}
