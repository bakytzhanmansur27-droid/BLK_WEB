"use client";

import {
  BookOpen,
  CalendarDays,
  Check,
  ClipboardList,
  GraduationCap,
  ImageOff,
  Sparkles,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { GlassTab, GlassTabs } from "@/components/glass/tabs";
import { BackgroundLayer } from "@/components/glass/student-background";
import { useStudentId } from "@/components/student/data";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  BACKGROUND_CATEGORIES,
  BLUR_MAX,
  BLUR_MIN,
  DIM_MAX,
  NO_BACKGROUND,
  backgroundById,
  backgroundName,
  backgroundsOf,
  clampBlur,
  clampDim,
  dimMin,
  samePrefs,
  withBackground,
  type BackgroundCategory,
  type BackgroundPrefs,
} from "@/lib/backgrounds";
import { DataError } from "@/lib/data";
import {
  setPersonalBackground,
  usePersonalBackground,
} from "@/lib/data/personal-background";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { groupLine } from "@/lib/data/selectors";
import { locale, tr } from "@/lib/i18n";

/** Ширина рамки предпросмотра; экран телефона — 390 */
const PREVIEW_WIDTH = 180;

function categoryLabel(c: BackgroundCategory) {
  switch (c) {
    case "city":
      return tr("common.backgrounds.cat_city");
    case "anime":
      return tr("common.backgrounds.cat_anime");
    case "cars":
      return tr("common.backgrounds.cat_cars");
    case "nature":
      return tr("common.backgrounds.cat_nature");
    case "space":
      return tr("common.backgrounds.cat_space");
    case "mono":
      return tr("common.backgrounds.cat_mono");
  }
}

/**
 * Настройки студента → «Фоны»: коллекция по категориям, живой предпросмотр
 * главного экрана с текущими ползунками, «Применить» и «Сбросить». Пока не
 * применено — меняется только предпросмотр. Акцент — отдельный раздел.
 */
export function BackgroundPicker() {
  const api = useDataApi();
  const saved = usePersonalBackground();
  const [draft, setDraft] = useState<BackgroundPrefs>(saved);
  const [category, setCategory] = useState<BackgroundCategory>(
    () => backgroundById(saved.backgroundId)?.category ?? "city",
  );
  const [saving, setSaving] = useState(false);
  // Выбор пришёл с сервера позже (другое устройство) — черновик следом,
  // если его ещё не трогали
  const [base, setBase] = useState(saved);
  if (base !== saved) {
    setBase(saved);
    if (samePrefs(draft, base)) setDraft(saved);
  }
  const previewRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  // Вкладка выбранного фона может быть за краем ленты — прокрутить к ней
  useEffect(() => {
    const list = tabsRef.current;
    const on = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !on) return;
    const box = list.getBoundingClientRect();
    const tab = on.getBoundingClientRect();
    list.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
  }, [category]);
  const lang = locale();

  const bg = backgroundById(draft.backgroundId);
  const changed = !samePrefs(draft, saved);

  function choose(id: string | null) {
    setDraft((d) => withBackground(d, id));
    // На телефоне предпросмотр выше сетки — показать его
    previewRef.current?.scrollIntoView({
      block: "nearest",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }

  async function save(next: BackgroundPrefs, done: string) {
    if (saving) return;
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

  function reset() {
    setDraft(NO_BACKGROUND);
    void save(NO_BACKGROUND, tr("common.backgrounds.sbrosheno"));
  }

  const minDim = dimMin(bg);

  return (
    <div className="flex flex-col gap-5 md:flex-row md:items-start">
      <div
        ref={previewRef}
        className="flex shrink-0 flex-col items-center gap-2 scroll-mt-24"
      >
        <PreviewPhone prefs={draft} />
        <p className="text-center text-xs text-blk-muted" aria-live="polite">
          {bg ? backgroundName(bg, lang) : tr("common.backgrounds.bez_fona")}
        </p>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-col gap-3">
          <Slider
            label={tr("common.backgrounds.razmytie")}
            value={draft.blur}
            min={BLUR_MIN}
            max={BLUR_MAX}
            unit="px"
            disabled={!bg}
            onChange={(v) => setDraft((d) => ({ ...d, blur: clampBlur(v) }))}
          />
          <Slider
            label={tr("common.backgrounds.zatemnenie")}
            value={draft.dim}
            min={minDim}
            max={DIM_MAX}
            unit="%"
            disabled={!bg}
            onChange={(v) => setDraft((d) => ({ ...d, dim: clampDim(v, bg) }))}
          />
          {bg && minDim > 0 && (
            <p className="text-xs text-blk-muted">
              {tr("common.backgrounds.min_dim", { min: minDim })}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`${primaryButtonClass} disabled:opacity-50`}
            disabled={!changed || saving}
            onClick={() => void save(draft, tr("common.backgrounds.primeneno"))}
          >
            {tr("common.backgrounds.primenit")}
          </button>
          <button
            type="button"
            className={`${secondaryButtonClass} disabled:opacity-50`}
            disabled={saving || (!saved.backgroundId && !draft.backgroundId)}
            onClick={reset}
          >
            {tr("common.backgrounds.sbrosit")}
          </button>
        </div>

        <button
          type="button"
          aria-pressed={!draft.backgroundId}
          onClick={() => choose(null)}
          className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm ${
            draft.backgroundId
              ? "border-blk-border"
              : "border-blk-accent bg-(--blk-surface)"
          }`}
        >
          <ImageOff className="size-4 shrink-0 text-blk-muted" />
          <span className="flex-1">{tr("common.backgrounds.bez_fona")}</span>
          {!draft.backgroundId && (
            <Check className="size-4 shrink-0 text-blk-accent" />
          )}
        </button>

        <GlassTabs
          ref={tabsRef}
          label={tr("common.backgrounds.kategorii")}
          data-no-swipe
        >
          {BACKGROUND_CATEGORIES.map((c) => (
            <GlassTab
              key={c}
              active={c === category}
              panel="backgrounds-grid"
              onClick={() => setCategory(c)}
            >
              {categoryLabel(c)}
            </GlassTab>
          ))}
        </GlassTabs>

        <div
          id="backgrounds-grid"
          role="tabpanel"
          className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7"
        >
          {backgroundsOf(category).map((b) => {
            const on = b.id === draft.backgroundId;
            const name = backgroundName(b, lang);
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={on}
                aria-label={name}
                title={name}
                onClick={() => choose(b.id)}
                className={`relative aspect-[9/16] overflow-hidden rounded-xl border-2 ${
                  on ? "border-blk-accent" : "border-transparent"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- миниатюра как есть */}
                <img
                  src={b.thumb}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 size-full object-cover"
                />
                <span className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/80 to-transparent px-1.5 pt-4 pb-1 text-left text-xs text-white">
                  {name}
                </span>
                {on && (
                  <span className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-blk-accent text-[#1a1014]">
                    <Check className="size-4" />
                  </span>
                )}
              </button>
            );
          })}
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
      data-bg-on={prefs.backgroundId ? "" : undefined}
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
