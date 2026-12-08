"use client";

import {
  BookOpen,
  CalendarDays,
  Check,
  ClipboardList,
  GraduationCap,
  ImageOff,
  ImagePlus,
  LoaderCircle,
  Sparkles,
  Trash2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import {
  BackgroundLayer,
  useBackgroundPhoto,
  usePhotoFloor,
} from "@/components/glass/student-background";
import { useStudentId } from "@/components/student/data";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  BLUR_MAX,
  BLUR_MIN,
  DIM_MAX,
  NO_BACKGROUND,
  PHOTO_BACKGROUND,
  clampBlur,
  clampDim,
  dimMin,
  photoShown,
  samePrefs,
  type BackgroundPrefs,
} from "@/lib/background-prefs";
import { storePhoto } from "@/lib/background-photo";
import { DataError } from "@/lib/data";
import {
  setPersonalBackground,
  usePersonalBackground,
} from "@/lib/data/personal-background";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { groupLine } from "@/lib/data/selectors";
import {
  compressPhoto,
  photoInputError,
  type PhotoError,
} from "@/lib/image-compress";
import { tr } from "@/lib/i18n";

/** Ширина рамки предпросмотра; экран телефона — 390 */
const PREVIEW_WIDTH = 180;

const photoErrorText = (e: PhotoError) =>
  e === "type"
    ? tr("common.backgrounds.err_type")
    : e === "size"
      ? tr("common.backgrounds.err_size")
      : tr("common.backgrounds.err_decode");

/**
 * Настройки студента → «Фоны»: «Без фона» или «Своё фото» (загрузить,
 * заменить, удалить), ползунки «Размытие» и «Затемнение», живой предпросмотр
 * главного экрана. Загрузка сразу применяет фото; выбор и ползунки — по
 * «Применить». Акцент — отдельный раздел.
 */
export function BackgroundPicker() {
  const api = useDataApi();
  const saved = usePersonalBackground();
  const [draft, setDraft] = useState<BackgroundPrefs>(saved);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Выбор пришёл с сервера позже (другое устройство) — черновик следом,
  // если его ещё не трогали
  const [base, setBase] = useState(saved);
  if (base !== saved) {
    setBase(saved);
    if (samePrefs(draft, base)) setDraft(saved);
  }
  const inputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  const on = photoShown(draft);
  const photo = saved.photo;
  const thumb = useBackgroundPhoto(photo);
  const changed = !samePrefs(draft, saved);
  const busy = saving || uploading;

  function choose(next: typeof PHOTO_BACKGROUND | null) {
    if (next === PHOTO_BACKGROUND && !photo) {
      inputRef.current?.click();
      return;
    }
    setDraft((d) => ({
      ...d,
      photo,
      backgroundId: next,
      dim: next ? clampDim(d.dim) : d.dim,
    }));
    previewRef.current?.scrollIntoView({
      block: "nearest",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }

  async function save(next: BackgroundPrefs, done: string) {
    if (busy) return;
    const before = saved;
    setPersonalBackground(next);
    setSaving(true);
    try {
      await api.setMyBackground(next);
      toast.success(done);
    } catch (e) {
      setPersonalBackground(before);
      toast.error(
        e instanceof DataError
          ? e.message
          : tr("common.backgrounds.ne_sohranilos"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function upload(file: File) {
    const bad = photoInputError(file);
    if (bad) {
      toast.error(photoErrorText(bad));
      return;
    }
    setUploading(true);
    try {
      let compressed;
      try {
        compressed = await compressPhoto(file);
      } catch (e) {
        toast.error(photoErrorText(typeof e === "string" ? (e as PhotoError) : "decode"));
        return;
      }
      const uploaded = await api.uploadBackgroundPhoto(
        compressed.blob,
        compressed.ext,
      );
      // Сразу в кеш устройства — показ без повторного скачивания
      await storePhoto(uploaded, compressed.blob);
      const next: BackgroundPrefs = {
        backgroundId: PHOTO_BACKGROUND,
        blur: clampBlur(draft.blur),
        dim: clampDim(draft.dim),
        photo: uploaded,
      };
      // Загрузка уже выбрала фото в базе; ползунки — как в черновике
      await api.setMyBackground(next).catch(() => {});
      setPersonalBackground(next);
      setDraft(next);
      toast.success(tr("common.backgrounds.zagruzheno"));
    } catch (e) {
      toast.error(
        e instanceof DataError
          ? e.message
          : tr("common.backgrounds.err_upload"),
      );
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    if (busy || !photo) return;
    const before = saved;
    setPersonalBackground(NO_BACKGROUND);
    setDraft(NO_BACKGROUND);
    setSaving(true);
    try {
      await api.deleteBackgroundPhoto();
      toast.success(tr("common.backgrounds.udaleno"));
    } catch (e) {
      setPersonalBackground(before);
      setDraft(before);
      toast.error(
        e instanceof DataError
          ? e.message
          : tr("common.backgrounds.ne_sohranilos"),
      );
    } finally {
      setSaving(false);
    }
  }

  // Порог по самому фото (измеряется при показе), до замера — общий
  const floor = usePhotoFloor(on ? draft.photo : null);
  const minDim = Math.max(dimMin(on), floor ?? 0);

  return (
    <div className="flex flex-col gap-5 md:flex-row md:items-start">
      <div
        ref={previewRef}
        className="flex shrink-0 flex-col items-center gap-2 scroll-mt-24"
      >
        <PreviewPhone prefs={draft} />
        <p className="text-center text-xs text-blk-muted" aria-live="polite">
          {on
            ? tr("common.backgrounds.svoe_foto")
            : tr("common.backgrounds.bez_fona")}
        </p>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div
          role="radiogroup"
          aria-label={tr("common.backgrounds.title")}
          className="grid grid-cols-2 gap-2"
        >
          <button
            type="button"
            role="radio"
            aria-checked={!draft.backgroundId}
            disabled={busy}
            onClick={() => choose(null)}
            className={`flex min-h-24 flex-col items-start justify-between gap-2 rounded-xl border-2 p-3 text-left text-sm ${
              draft.backgroundId
                ? "border-blk-border"
                : "border-blk-accent bg-(--blk-surface)"
            }`}
          >
            <span className="flex w-full items-center justify-between">
              <ImageOff className="size-5 text-blk-muted" />
              {!draft.backgroundId && (
                <Check className="size-4 text-blk-accent" />
              )}
            </span>
            <span className="font-medium">
              {tr("common.backgrounds.bez_fona")}
            </span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={on}
            disabled={busy}
            onClick={() => choose(PHOTO_BACKGROUND)}
            className={`relative flex min-h-24 flex-col items-start justify-between gap-2 overflow-hidden rounded-xl border-2 p-3 text-left text-sm ${
              on ? "border-blk-accent" : "border-blk-border"
            }`}
          >
            {thumb && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- своё фото из кеша устройства */}
                <img
                  src={thumb}
                  alt=""
                  className="absolute inset-0 size-full object-cover"
                />
                <span className="absolute inset-0 bg-linear-to-t from-black/80 to-black/20" />
              </>
            )}
            <span className="relative flex w-full items-center justify-between">
              <ImagePlus className="size-5 text-white" />
              {on && (
                <span className="grid size-6 place-items-center rounded-full bg-blk-accent text-(--blk-on-accent)">
                  <Check className="size-4" />
                </span>
              )}
            </span>
            <span className="relative font-medium text-white">
              {tr("common.backgrounds.svoe_foto")}
              {!photo && (
                <span className="block text-xs font-normal text-[#c9c9cf]">
                  {tr("common.backgrounds.net_foto")}
                </span>
              )}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`${secondaryButtonClass} disabled:opacity-50`}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <ImagePlus className="size-4" />
            )}
            {uploading
              ? tr("common.backgrounds.zagruzka")
              : photo
                ? tr("common.backgrounds.zamenit")
                : tr("common.backgrounds.zagruzit")}
          </button>
          {photo && (
            <button
              type="button"
              className={`${secondaryButtonClass} text-[#ff8fae] disabled:opacity-50`}
              disabled={busy}
              onClick={() => void remove()}
            >
              <Trash2 className="size-4" />
              {tr("common.backgrounds.udalit")}
            </button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            data-testid="background-photo-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void upload(file);
            }}
          />
        </div>
        <p className="text-xs text-blk-muted">
          {tr("common.backgrounds.formaty")}
        </p>

        <div className="flex flex-col gap-3">
          <Slider
            label={tr("common.backgrounds.razmytie")}
            value={draft.blur}
            min={BLUR_MIN}
            max={BLUR_MAX}
            unit="px"
            disabled={!on}
            onChange={(v) => setDraft((d) => ({ ...d, blur: clampBlur(v) }))}
          />
          <Slider
            label={tr("common.backgrounds.zatemnenie")}
            value={Math.max(draft.dim, minDim)}
            min={minDim}
            max={DIM_MAX}
            unit="%"
            disabled={!on}
            onChange={(v) =>
              setDraft((d) => ({ ...d, dim: Math.max(minDim, clampDim(v)) }))
            }
          />
          {on && minDim > 0 && (
            <p className="text-xs text-blk-muted">
              {tr("common.backgrounds.min_dim", { min: minDim })}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`${primaryButtonClass} disabled:opacity-50`}
            disabled={!changed || busy}
            onClick={() => void save(draft, tr("common.backgrounds.primeneno"))}
          >
            {tr("common.backgrounds.primenit")}
          </button>
          <button
            type="button"
            className={`${secondaryButtonClass} disabled:opacity-50`}
            disabled={busy || (!saved.backgroundId && !draft.backgroundId)}
            onClick={() => {
              const next = { ...NO_BACKGROUND, photo };
              setDraft(next);
              void save(next, tr("common.backgrounds.sbrosheno"));
            }}
          >
            {tr("common.backgrounds.sbrosit")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  unit,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  disabled: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className={`flex flex-col gap-1.5 ${disabled ? "opacity-50" : ""}`}>
      <span className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="text-blk-muted tabular-nums">
          {value} {unit}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-blk-accent"
        data-no-swipe
      />
    </label>
  );
}

/** Главный экран телефона в рамке: тот же слой фона и стекло, что в кабинете. */
function PreviewPhone({ prefs }: { prefs: BackgroundPrefs }) {
  const db = useDatabase();
  const id = useStudentId();
  const student = db.students.find((s) => s.id === id) ?? db.students[0];
  const name = student?.name.split(" ").slice(0, 2).join(" ") ?? "";
  const tiles: [LucideIcon, string][] = [
    [Sparkles, "Blink"],
    [CalendarDays, tr("common.backgrounds.p_schedule")],
    [GraduationCap, tr("common.backgrounds.p_grades")],
    [ClipboardList, tr("common.backgrounds.p_tests")],
    [BookOpen, tr("common.backgrounds.p_study")],
    [UserRound, tr("common.backgrounds.p_profile")],
  ];
  return (
    <div
      style={{ "--preview-w": `${PREVIEW_WIDTH}px` } as CSSProperties}
      data-bg-on={photoShown(prefs) ? "" : undefined}
      className="g-bg-frame relative aspect-[9/19.5] w-[var(--preview-w)] overflow-hidden rounded-[28px] border border-blk-border"
      aria-hidden
    >
      <div className="g-aurora g-bg-preview" />
      <BackgroundLayer prefs={prefs} preview scale={PREVIEW_WIDTH / 390} />
      <div className="relative z-[1] flex h-full flex-col gap-2 px-2.5 pt-6 pb-3 text-[9px] leading-tight">
        <div className="flex items-center gap-1.5">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-(--blk-surface-2) text-[8px]">
            {name.slice(0, 1)}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold text-blk-text">
              {name}
            </span>
            <span className="block truncate text-blk-muted">
              {student ? groupLine(db, student.group) : ""}
            </span>
          </span>
        </div>
        <div className="g-neon rounded-2xl p-2">
          <span className="block text-blk-muted">
            {tr("common.backgrounds.p_next")}
          </span>
          <span className="mt-0.5 block h-1.5 w-3/4 rounded-full bg-white/70" />
          <span className="mt-1 block h-1.5 w-1/2 rounded-full bg-white/35" />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {tiles.map(([Icon, label]) => (
            <span
              key={label}
              className="g-surface flex flex-col gap-1 rounded-xl p-2"
            >
              <Icon className="size-3 text-blk-accent" />
              <span className="truncate text-blk-text">{label}</span>
              <span className="truncate text-blk-muted">···</span>
            </span>
          ))}
        </div>
        <div className="g-surface mt-auto flex h-7 items-center justify-around rounded-full">
          {[0, 1, 2, 3, 4].map((i) => (
            <span
              key={i}
              className={`rounded-full ${i === 2 ? "size-4 bg-blk-accent" : "size-1.5 bg-white/50"}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
