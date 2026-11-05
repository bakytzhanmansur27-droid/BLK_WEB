"use client";

import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  FilePen,
  FileText,
  FileUp,
  FolderOpen,
  Info,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
  usePendingSubmit,
} from "@/components/ui/modal";
import {
  canExtractText,
  extensionOf,
  extractText,
  ExtractTextError,
} from "@/lib/ai/extract-text";
import {
  canFallbackToDemo,
  defaultTestTitle,
  demoEngine,
  DIFFICULTIES,
  GENERATE_COOLDOWN_SEC,
  generateTest,
  GenerateTestError,
  getGenerator,
  MAX_QUESTIONS,
  MIN_QUESTIONS,
  MIN_SOURCE_CHARS,
  regenerateQuestion,
  TEST_LANGUAGES,
  type Difficulty,
  type GeneratedQuestion,
  type GenerateTestInput,
  type TestGenerator,
  type TestLanguage,
} from "@/lib/ai/test-generator";
import {
  DataError,
  formatSize,
  subjectName,
  teacherSubjectsByGroup,
  TEST_KIND_HINT,
  TEST_KINDS,
  type Test,
  type TestKind,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { useTeacherId } from "./data";
import { MAX_TIME } from "./tests-data";

type Step = "source" | "params" | "loading" | "preview";

type EditableQuestion = {
  id: string;
  text: string;
  options: string[];
  /** null — правильный ещё не выбран (вопрос добавлен вручную) */
  correct: number | null;
  regenerating?: boolean;
};

type QuestionErrors = Partial<Record<"text" | "options" | "correct", string>>;

const STEPS: { id: Step; label: string }[] = [
  { id: "source", label: "Материал" },
  { id: "params", label: "Параметры" },
  { id: "preview", label: "Вопросы" },
];

const LOADING_LINES = [
  "Читаю материал…",
  "Выделяю ключевые понятия…",
  "Составляю вопросы…",
  "Подбираю варианты ответов…",
  "Проверяю правильные ответы…",
];

const EMPTY_OPTIONS = 4;

const toEditable = (q: GeneratedQuestion): EditableQuestion => ({
  id: crypto.randomUUID(),
  text: q.text,
  options: q.options,
  correct: q.correct,
});

const toGenerated = (q: EditableQuestion): GeneratedQuestion => ({
  text: q.text,
  options: q.options,
  correct: q.correct ?? 0,
});

function questionErrors(q: EditableQuestion): QuestionErrors {
  const e: QuestionErrors = {};
  if (!q.text.trim()) e.text = "Введите текст вопроса";
  if (q.options.some((o) => !o.trim()))
    e.options = "Заполните все варианты ответа";
  else if (
    new Set(q.options.map((o) => o.trim().toLowerCase())).size <
    q.options.length
  )
    e.options = "Варианты ответа повторяются";
  if (q.correct === null) e.correct = "Отметьте правильный ответ";
  return e;
}

function DemoBanner({ fallback }: { fallback: boolean }) {
  return (
    <div className="mx-6 mt-5 flex items-start gap-2.5 rounded-xl border border-amber-300/25 bg-amber-300/5 px-3.5 py-2.5 text-xs text-amber-200/90">
      <Info className="mt-px size-4 shrink-0 text-amber-300" />
      <span>
        <span className="font-medium text-amber-300">Демо-режим:</span>{" "}
        {fallback ? "ИИ был недоступен, поэтому" : "ИИ не подключён, поэтому"}{" "}
        вопросы составляются из текста материала автоматически — проверьте их
        перед сохранением.
      </span>
    </div>
  );
}

function Stepper({ step }: { step: Step }) {
  const current =
    step === "loading" ? 1 : STEPS.findIndex((s) => s.id === step);
  return (
    <ol className="flex items-center gap-2 px-6 pt-5 text-xs">
      {STEPS.map((s, i) => (
        <li key={s.id} className="flex items-center gap-2">
          {i > 0 && <span className="h-px w-6 bg-blk-border" />}
          <span
            className={`flex size-5 items-center justify-center rounded-full text-[11px] font-semibold ${
              i < current
                ? "bg-blk-accent text-[#1a1014]"
                : i === current
                  ? "border border-blk-accent text-blk-accent"
                  : "border border-blk-border text-blk-muted"
            }`}
          >
            {i < current ? <Check className="size-3" strokeWidth={3} /> : i + 1}
          </span>
          <span className={i === current ? "text-blk-text" : "text-blk-muted"}>
            {s.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`flex-1 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
            value === o.id
              ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
              : "border-blk-border text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Footer({ children, info }: { children: ReactNode; info?: ReactNode }) {
  return (
    <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-blk-border bg-blk-card px-6 py-4">
      <span className="text-xs text-blk-muted">{info}</span>
      <div className="flex flex-wrap gap-3">{children}</div>
    </div>
  );
}

/** Экран ожидания: кольцо, «скелеты» вопросов и сменяющиеся подписи. */
function Generating({
  count,
  onCancel,
}: {
  count: number;
  onCancel: () => void;
}) {
  const [line, setLine] = useState(0);
  useEffect(() => {
    const id = setInterval(
      () => setLine((n) => Math.min(n + 1, LOADING_LINES.length - 1)),
      700,
    );
    return () => clearInterval(id);
  }, []);
  return (
    <div
      className="flex flex-col items-center px-6 pt-10 pb-8"
      aria-live="polite"
    >
      <div className="relative flex size-20 items-center justify-center">
        <span className="absolute inset-0 rounded-full border-2 border-blk-accent/15" />
        <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-blk-accent motion-safe:animate-spin" />
        <span className="blk-glow flex size-12 items-center justify-center rounded-full bg-blk-accent/10">
          <Sparkles className="size-6 text-blk-accent motion-safe:animate-pulse" />
        </span>
      </div>
      <p
        key={line}
        className="mt-5 text-sm font-medium motion-safe:animate-[blk-rise_0.35s_ease-out]"
      >
        {LOADING_LINES[line]}
      </p>
      <p className="mt-1 text-xs text-blk-muted">
        Готовлю {count} вопр. — обычно это занимает несколько секунд
      </p>
      <div className="mt-4 h-1 w-56 overflow-hidden rounded-full bg-[#26262c]">
        <div className="h-full w-1/3 rounded-full bg-blk-accent motion-safe:animate-[blk-ai-bar_1.4s_ease-in-out_infinite]" />
      </div>
      <ul className="mt-8 flex w-full flex-col gap-2.5" aria-hidden>
        {[0, 1, 2].map((i) => (
          <li
            key={i}
            className="rounded-xl border border-blk-border bg-[#17171b] p-4 motion-safe:animate-pulse"
            style={{ animationDelay: `${i * 180}ms` }}
          >
            <div className="h-3 w-3/4 rounded bg-[#26262c]" />
            <div className="mt-3 grid grid-cols-2 gap-2">
              {[0, 1, 2, 3].map((j) => (
                <div key={j} className="h-2.5 rounded bg-[#1f1f24]" />
              ))}
            </div>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onCancel}
        className={`${secondaryButtonClass} mt-6`}
      >
        Отмена
      </button>
    </div>
  );
}

export function AiTestWizard({
  defaultGroup,
  onClose,
  onSaved,
}: {
  defaultGroup: string;
  onClose: () => void;
  onSaved: (test: Test) => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const teacherId = useTeacherId();
  const [step, setStep] = useState<Step>("source");

  // ─── Источник
  const [tab, setTab] = useState<"materials" | "text">("materials");
  const [materialId, setMaterialId] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourceText, setSourceText] = useState("");
  const [sourceName, setSourceName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const extractRun = useRef(0);

  const materials = db.materials
    .filter((m) => m.teacherId === teacherId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // ─── Параметры: группа × дисциплина — как RLS тестов
  const pairs = teacherSubjectsByGroup(db, teacherId).flatMap((p) =>
    p.subjectIds.map((subjectId) => ({
      key: `${p.group}|${subjectId}`,
      group: p.group,
      subjectId,
      label: `${p.group} · ${subjectName(db, subjectId)}`,
    })),
  );
  const [pairKey, setPairKey] = useState(
    () => (pairs.find((p) => p.group === defaultGroup) ?? pairs[0])?.key ?? "",
  );
  const pair = pairs.find((p) => p.key === pairKey) ?? null;
  const [count, setCount] = useState(10);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [language, setLanguage] = useState<TestLanguage>("ru");

  // ─── Вопросы
  const [questions, setQuestions] = useState<EditableQuestion[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [timeLimit, setTimeLimit] = useState("15");
  const [kind, setKind] = useState<TestKind>("Обычный");
  const [checked, setChecked] = useState(false);
  const [pending, submit] = usePendingSubmit();
  const generateRun = useRef(0);
  const lastQuestionRef = useRef<HTMLTextAreaElement>(null);

  // ─── Движок: ИИ, если сервер ответил, что ключ есть, иначе демо
  const [engine, setEngine] = useState<TestGenerator | null>(null);
  /** Каким движком составлены вопросы на экране (демо — после сбоя ИИ). */
  const [resultKind, setResultKind] = useState<TestGenerator["kind"] | null>(
    null,
  );
  /** Секунд до следующей генерации ИИ (не чаще GENERATE_COOLDOWN_SEC). */
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    let alive = true;
    void getGenerator().then((g) => alive && setEngine(g));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);
  const isDemo =
    engine?.kind === "demo" || (step === "preview" && resultKind === "demo");

  const scope = () =>
    pair ? { groupId: pair.group, subjectId: pair.subjectId } : null;

  const input = (): GenerateTestInput => ({
    sourceText,
    subject: pair ? subjectName(db, pair.subjectId) : "",
    count,
    difficulty,
    language,
    type: "single",
  });

  async function loadText(file: Blob, name: string, from: string | null) {
    const run = ++extractRun.current;
    setExtracting(true);
    setSourceError(null);
    try {
      const text = await extractText(file, name);
      if (run !== extractRun.current) return;
      setSourceText(text);
      setSourceName(from ?? name);
    } catch (e) {
      if (run !== extractRun.current) return;
      setSourceText("");
      setSourceName(null);
      setSourceError(
        e instanceof ExtractTextError
          ? e.message
          : "Не удалось прочитать файл — вставьте текст вручную",
      );
    } finally {
      if (run === extractRun.current) setExtracting(false);
    }
  }

  async function pickMaterial(id: string) {
    const m = materials.find((x) => x.id === id);
    if (!m) return;
    setMaterialId(id);
    // Материал группы и дисциплины — сразу подставить в параметры
    const match = pairs.find(
      (p) => p.group === m.group && p.subjectId === m.subjectId,
    );
    if (match) setPairKey(match.key);
    const run = ++extractRun.current;
    setExtracting(true);
    setSourceError(null);
    try {
      const url = await api.getFileUrl("material", m.storagePath, m.name);
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      if (run !== extractRun.current) return;
      await loadText(await res.blob(), m.name, m.name);
    } catch (e) {
      if (run !== extractRun.current) return;
      setExtracting(false);
      setSourceText("");
      setSourceName(null);
      setSourceError(
        e instanceof DataError
          ? e.message
          : "Не удалось скачать файл материала",
      );
    }
  }

  async function generate(forced?: TestGenerator) {
    const target = scope();
    if (!target) return;
    const run = ++generateRun.current;
    const back = step === "preview" ? "preview" : "params";
    setStep("loading");
    const using = forced ?? engine ?? (await getGenerator());
    if (using.kind === "ai") setCooldown(GENERATE_COOLDOWN_SEC);
    try {
      const result = await generateTest(using, input(), target);
      if (run !== generateRun.current) return;
      setResultKind(using.kind);
      setQuestions(result.questions.map(toEditable));
      setNotice(result.notice ?? null);
      setChecked(false);
      setTitle(
        defaultTestTitle(
          pair ? subjectName(db, pair.subjectId) : "",
          sourceText,
        ),
      );
      setTimeLimit(
        String(
          Math.min(
            MAX_TIME,
            Math.max(5, Math.round(result.questions.length * 1.5)),
          ),
        ),
      );
      setStep("preview");
    } catch (e) {
      if (run !== generateRun.current) return;
      setStep(back);
      if (e instanceof GenerateTestError && e.code === "cooldown") {
        setCooldown(e.retryAfter ?? GENERATE_COOLDOWN_SEC);
        toast.error(e.message);
        return;
      }
      toast.error("Тест не сгенерирован", {
        description:
          e instanceof GenerateTestError
            ? e.message
            : "Что-то пошло не так — попробуйте ещё раз",
        action:
          using.kind === "ai" && canFallbackToDemo(e)
            ? {
                label: "Сгенерировать в демо-режиме",
                onClick: () => void generate(demoEngine),
              }
            : undefined,
      });
    }
  }

  function cancelGenerate() {
    generateRun.current++;
    setStep("params");
  }

  function patchQuestion(id: string, patch: Partial<EditableQuestion>) {
    setQuestions((qs) => qs.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  }

  async function regenerate(index: number, forced?: TestGenerator) {
    const target = questions[index];
    const where = scope();
    if (!where) return;
    const using = forced ?? engine ?? (await getGenerator());
    patchQuestion(target.id, { regenerating: true });
    try {
      const next = await regenerateQuestion(
        using,
        input(),
        questions.map(toGenerated),
        index,
        where,
      );
      patchQuestion(target.id, { ...next, regenerating: false });
    } catch (e) {
      patchQuestion(target.id, { regenerating: false });
      toast.error("Вопрос не перегенерирован", {
        description:
          e instanceof GenerateTestError ? e.message : "Попробуйте ещё раз",
        action:
          using.kind === "ai" && canFallbackToDemo(e)
            ? {
                label: "Заменить в демо-режиме",
                onClick: () => void regenerate(index, demoEngine),
              }
            : undefined,
      });
    }
  }

  function addQuestion() {
    setQuestions((qs) => [
      ...qs,
      {
        id: crypto.randomUUID(),
        text: "",
        options: Array.from({ length: EMPTY_OPTIONS }, () => ""),
        correct: null,
      },
    ]);
    requestAnimationFrame(() => {
      lastQuestionRef.current?.focus();
      lastQuestionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  }

  const time = Number(timeLimit);
  const titleError =
    checked && !title.trim() ? "Введите название теста" : undefined;
  const timeError =
    checked && (!Number.isInteger(time) || time < 1 || time > MAX_TIME)
      ? `От 1 до ${MAX_TIME} минут`
      : undefined;

  function save() {
    setChecked(true);
    const bad = questions.filter((q) => Object.keys(questionErrors(q)).length);
    if (
      !title.trim() ||
      !Number.isInteger(time) ||
      time < 1 ||
      time > MAX_TIME ||
      bad.length ||
      !questions.length ||
      !pair
    ) {
      toast.error("Черновик не сохранён", {
        description: !questions.length
          ? "Добавьте хотя бы один вопрос"
          : bad.length
            ? `Проверьте вопросы с ошибками: ${bad.length}`
            : "Проверьте название и лимит времени",
      });
      return;
    }
    void submit(async () => {
      let test: Test;
      try {
        test = await api.saveTestDraft(null, {
          title: title.trim(),
          subjectId: pair.subjectId,
          group: pair.group,
          timeLimit: time,
          kind,
          questions: questions.map((q) => ({
            text: q.text.trim(),
            options: q.options.map((o) => o.trim()),
            correct: [q.correct!],
          })),
        });
      } catch (e) {
        toastDataError(e, "Черновик не сохранён");
        return;
      }
      onSaved(test);
    });
  }

  function requestClose() {
    const hasWork =
      (step === "preview" && questions.length > 0) || step === "loading";
    if (
      !hasWork ||
      window.confirm("Закрыть? Сгенерированные вопросы не сохранятся.")
    ) {
      generateRun.current++;
      onClose();
    }
  }

  const chars = sourceText.trim().length;
  const sourceReady = chars >= MIN_SOURCE_CHARS && !extracting;
  const correctTotal = questions.filter((q) => q.correct !== null).length;

  return (
    <Modal
      title="Создать тест с ИИ"
      onClose={requestClose}
      size="lg"
      closeOnBackdrop={false}
    >
      <Stepper step={step} />
      {isDemo && <DemoBanner fallback={engine?.kind === "ai"} />}

      {step === "source" && (
        <>
          <div className="px-6 pt-5">
            <div className="flex gap-1.5">
              {(
                [
                  { id: "materials", label: "Мои материалы", icon: FolderOpen },
                  { id: "text", label: "Вставить текст", icon: ClipboardPaste },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                    tab === t.id
                      ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                      : "border-blk-border text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
                  }`}
                >
                  <t.icon className="size-3.5" />
                  {t.label}
                </button>
              ))}
            </div>

            {tab === "materials" && (
              <ul className="mt-4 flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-1">
                {materials.map((m) => {
                  const ok = canExtractText(m.name);
                  const active = materialId === m.id;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        disabled={!ok || extracting}
                        onClick={() => pickMaterial(m.id)}
                        title={ok ? undefined : "Нужен PDF, DOCX или TXT"}
                        className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors disabled:cursor-not-allowed ${
                          active
                            ? "border-blk-accent/50 bg-blk-accent/5"
                            : "border-blk-border bg-[#17171b] hover:border-[#34343b]"
                        } ${ok ? "" : "opacity-45"}`}
                      >
                        <FileText
                          className={`size-4 shrink-0 ${active ? "text-blk-accent" : "text-blk-muted"}`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">
                            {m.name}
                          </span>
                          <span className="block truncate text-xs text-blk-muted">
                            {m.category} · {m.group ?? "Все группы"}
                            {m.subjectId
                              ? ` · ${subjectName(db, m.subjectId)}`
                              : ""}{" "}
                            · {formatSize(m.size)}
                          </span>
                        </span>
                        {active && extracting ? (
                          <LoaderCircle className="size-4 shrink-0 animate-spin text-blk-accent" />
                        ) : !ok ? (
                          <span className="shrink-0 text-[11px] text-blk-muted uppercase">
                            {extensionOf(m.name).slice(1) || "файл"}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
                {materials.length === 0 && (
                  <li className="rounded-xl border border-dashed border-[#3a3a42] px-4 py-6 text-center text-sm text-blk-muted">
                    Материалов пока нет — загрузите их во вкладке «Задания &
                    Файлы» или вставьте текст
                  </li>
                )}
              </ul>
            )}

            {tab === "text" && (
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-blk-muted">
                <button
                  type="button"
                  disabled={extracting}
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-lg border border-blk-border px-2.5 py-1.5 text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-accent disabled:opacity-50"
                >
                  {extracting ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : (
                    <FileUp className="size-3.5" />
                  )}
                  Файл с компьютера
                </button>
                PDF, DOCX или TXT — файл никуда не загружается
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) {
                      setMaterialId(null);
                      void loadText(file, file.name, null);
                    }
                  }}
                />
              </div>
            )}

            {sourceError && (
              <p className="mt-3 rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/5 px-3.5 py-2.5 text-sm text-[#ff8fae]">
                {sourceError}
              </p>
            )}

            {(tab === "text" || sourceText) && (
              <div className="mt-4">
                <Field
                  label={
                    sourceName
                      ? `Текст из «${sourceName}» — можно поправить`
                      : "Текст материала"
                  }
                >
                  <textarea
                    rows={tab === "text" ? 10 : 6}
                    value={sourceText}
                    onChange={(e) => {
                      setSourceText(e.target.value);
                      setSourceError(null);
                    }}
                    placeholder="Вставьте текст лекции, конспекта или главы учебника"
                    className={`${fieldClass} resize-y font-normal leading-relaxed`}
                  />
                </Field>
                <p
                  className={`mt-1.5 text-xs ${
                    chars && chars < MIN_SOURCE_CHARS
                      ? "text-amber-300"
                      : "text-blk-muted"
                  }`}
                >
                  {chars.toLocaleString("ru-RU")} симв.
                  {chars < MIN_SOURCE_CHARS &&
                    ` · нужно хотя бы ${MIN_SOURCE_CHARS}`}
                </p>
              </div>
            )}
          </div>
          <Footer info={sourceName ? `Источник: ${sourceName}` : undefined}>
            <button
              type="button"
              onClick={requestClose}
              className={secondaryButtonClass}
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={!sourceReady}
              onClick={() => setStep("params")}
              className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              Далее
            </button>
          </Footer>
        </>
      )}

      {step === "params" && (
        <>
          <div className="grid gap-5 px-6 pt-5 pb-6 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Группа и дисциплина">
                <select
                  value={pairKey}
                  onChange={(e) => setPairKey(e.target.value)}
                  className={fieldClass}
                >
                  {pairs.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between text-xs font-medium text-[#c9c9cf]">
                <label htmlFor="ai-count">Количество вопросов</label>
                <span className="text-sm font-semibold text-blk-accent tabular-nums">
                  {count}
                </span>
              </div>
              <input
                id="ai-count"
                type="range"
                min={MIN_QUESTIONS}
                max={MAX_QUESTIONS}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="mt-2 w-full accent-(--color-blk-accent)"
              />
              <div className="flex justify-between text-[11px] text-blk-muted tabular-nums">
                <span>{MIN_QUESTIONS}</span>
                <span>{MAX_QUESTIONS}</span>
              </div>
            </div>
            <div className="sm:col-span-2">
              <span className="text-xs font-medium text-[#c9c9cf]">
                Сложность
              </span>
              <div className="mt-1.5">
                <Segmented
                  label="Сложность"
                  value={difficulty}
                  options={DIFFICULTIES}
                  onChange={setDifficulty}
                />
              </div>
            </div>
            <Field label="Тип вопросов">
              <select disabled className={`${fieldClass} disabled:opacity-70`}>
                <option>Один правильный ответ</option>
              </select>
            </Field>
            <div>
              <span className="text-xs font-medium text-[#c9c9cf]">
                Язык теста
              </span>
              <div className="mt-1.5">
                <Segmented
                  label="Язык теста"
                  value={language}
                  options={TEST_LANGUAGES}
                  onChange={setLanguage}
                />
              </div>
              {language === "kk" && engine?.kind === "demo" && (
                <p className="mt-1.5 text-xs text-blk-muted">
                  В демо-режиме на казахском — только формулировки вопросов,
                  ответы — на языке материала
                </p>
              )}
            </div>
          </div>
          <Footer info={`${chars.toLocaleString("ru-RU")} симв. материала`}>
            <button
              type="button"
              onClick={() => setStep("source")}
              className={secondaryButtonClass}
            >
              <ArrowLeft className="size-4" />
              Назад
            </button>
            <button
              type="button"
              disabled={!pair || cooldown > 0}
              onClick={() => void generate()}
              className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <Sparkles className="size-4" />
              {cooldown > 0 ? `Подождите ${cooldown} с` : "Сгенерировать"}
            </button>
          </Footer>
        </>
      )}

      {step === "loading" && (
        <Generating count={count} onCancel={cancelGenerate} />
      )}

      {step === "preview" && (
        <>
          <div className="grid gap-4 px-6 pt-5 sm:grid-cols-[1fr_9rem_8rem]">
            <Field label="Название теста" error={titleError}>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={fieldClass}
              />
            </Field>
            <Field label="Тип теста">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as TestKind)}
                title={TEST_KIND_HINT()}
                className={fieldClass}
              >
                {TEST_KINDS.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </Field>
            <Field label="Лимит, мин" error={timeError}>
              <input
                inputMode="numeric"
                value={timeLimit}
                onChange={(e) =>
                  setTimeLimit(e.target.value.replace(/\D/g, "").slice(0, 3))
                }
                className={fieldClass}
              />
            </Field>
          </div>
          {kind !== "Обычный" && (
            <p className="mx-6 mt-1.5 text-xs text-blk-muted">
              {TEST_KIND_HINT()}
            </p>
          )}

          {notice && (
            <p className="mx-6 mt-4 rounded-xl border border-amber-300/25 bg-amber-300/5 px-3.5 py-2.5 text-xs text-amber-200/90">
              {notice}
            </p>
          )}

          <div className="px-6 pt-5 pb-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">
                Вопросы{" "}
                <span className="text-blk-muted">· {questions.length}</span>
              </h3>
              <span className="text-xs text-blk-muted">
                {pair?.label} · правильный ответ — кружок слева
              </span>
            </div>

            <ol className="mt-3 flex flex-col gap-3">
              {questions.map((q, qi) => {
                const qe = checked ? questionErrors(q) : {};
                const isLast = qi === questions.length - 1;
                return (
                  <li
                    key={q.id}
                    className={`rounded-xl border bg-[#17171b] p-4 transition-opacity motion-safe:animate-[blk-rise_0.3s_ease-out] ${
                      Object.keys(qe).length
                        ? "border-[#ff5c8a]/40"
                        : "border-blk-border"
                    } ${q.regenerating ? "opacity-50" : ""}`}
                    aria-busy={q.regenerating}
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-2 flex size-6 shrink-0 items-center justify-center rounded-md bg-blk-accent/10 text-xs font-semibold text-blk-accent">
                        {qi + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <textarea
                          ref={isLast ? lastQuestionRef : undefined}
                          rows={2}
                          value={q.text}
                          disabled={q.regenerating}
                          onChange={(e) =>
                            patchQuestion(q.id, { text: e.target.value })
                          }
                          placeholder="Текст вопроса"
                          aria-label={`Текст вопроса ${qi + 1}`}
                          className={`${fieldClass} resize-none bg-[#101013]`}
                        />
                        {qe.text && (
                          <p className="mt-1 text-xs text-[#ff5c8a]">
                            {qe.text}
                          </p>
                        )}
                      </div>
                      <div className="mt-1.5 flex shrink-0">
                        <button
                          type="button"
                          title="Перегенерировать вопрос"
                          aria-label={`Перегенерировать вопрос ${qi + 1}`}
                          disabled={q.regenerating}
                          onClick={() => regenerate(qi)}
                          className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-blk-accent/10 hover:text-blk-accent disabled:pointer-events-none"
                        >
                          <RefreshCw
                            className={`size-4 ${q.regenerating ? "motion-safe:animate-spin" : ""}`}
                          />
                        </button>
                        <button
                          type="button"
                          title="Удалить вопрос"
                          aria-label={`Удалить вопрос ${qi + 1}`}
                          disabled={q.regenerating}
                          onClick={() =>
                            setQuestions((qs) =>
                              qs.filter((x) => x.id !== q.id),
                            )
                          }
                          className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae] disabled:pointer-events-none"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </div>

                    <ul
                      role="radiogroup"
                      aria-label={`Правильный ответ на вопрос ${qi + 1}`}
                      className="mt-3 flex flex-col gap-2 pl-9"
                    >
                      {q.options.map((o, oi) => {
                        const right = q.correct === oi;
                        return (
                          <li key={oi} className="flex items-center gap-2">
                            <button
                              type="button"
                              role="radio"
                              aria-checked={right}
                              aria-label={`Вариант ${oi + 1} правильный`}
                              title="Правильный ответ"
                              disabled={q.regenerating}
                              onClick={() =>
                                patchQuestion(q.id, { correct: oi })
                              }
                              className={`flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                right
                                  ? "border-blk-accent bg-blk-accent text-[#1a1014]"
                                  : "border-[#3a3a42] bg-[#101013] hover:border-blk-accent/60"
                              }`}
                            >
                              {right && (
                                <Check className="size-3" strokeWidth={3} />
                              )}
                            </button>
                            <input
                              value={o}
                              disabled={q.regenerating}
                              onChange={(e) =>
                                patchQuestion(q.id, {
                                  options: q.options.map((x, i) =>
                                    i === oi ? e.target.value : x,
                                  ),
                                })
                              }
                              placeholder={`Вариант ${oi + 1}`}
                              aria-label={`Вопрос ${qi + 1}, вариант ${oi + 1}`}
                              className={`w-full rounded-lg border bg-[#101013] px-3 py-2 text-sm outline-none transition-colors placeholder:text-blk-muted focus:border-blk-accent/60 ${
                                right
                                  ? "border-blk-accent/40"
                                  : "border-blk-border"
                              }`}
                            />
                          </li>
                        );
                      })}
                    </ul>
                    {(qe.options || qe.correct) && (
                      <p className="mt-2 pl-9 text-xs text-[#ff5c8a]">
                        {qe.options ?? qe.correct}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>

            <button
              type="button"
              onClick={addQuestion}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#3a3a42] py-3 text-sm text-[#c9c9cf] transition-colors hover:border-blk-accent/60 hover:bg-blk-accent/5 hover:text-blk-accent"
            >
              <Plus className="size-4" />
              Добавить вопрос вручную
            </button>
          </div>

          <Footer
            info={`${questions.length} вопр. · с ответом ${correctTotal}/${questions.length} · ${timeLimit || "—"} мин`}
          >
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    "Сгенерировать заново? Правки в вопросах пропадут.",
                  )
                )
                  void generate();
              }}
              disabled={cooldown > 0}
              className={`${secondaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <RefreshCw className="size-4" />
              {cooldown > 0 ? `Заново через ${cooldown} с` : "Заново"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={save}
              className={`${primaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
            >
              {pending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <FilePen className="size-4" />
              )}
              Сохранить как черновик теста
            </button>
          </Footer>
        </>
      )}
    </Modal>
  );
}
