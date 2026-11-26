"use client";

import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { tr } from "@/lib/i18n";

/**
 * Markdown ответов ИИ в чате Blink — свой небольшой разбор, без библиотек и
 * без HTML: всё — элементы React (текст экранирует React). Поддерживает то,
 * что разрешает промпт (lib/ai/blink-rules.ts, раздел «Формат»): заголовки,
 * списки, **жирный**, *курсив*, `код` и блоки ```язык с подсветкой. Ссылки
 * показываются текстом. Незакрытый блок кода (идёт стриминг) — тоже блок.
 */

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: string[] }
  | { kind: "code"; lang: string; code: string };

const BULLET = /^\s*(?:[-*•—])\s+(.*)$/;
const NUMBERED = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const FENCE = /^\s*```\s*([\w+#.-]*)\s*$/;

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r/g, "").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length)
      blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) code.push(lines[i++]);
      blocks.push({ kind: "code", lang: fence[1].toLowerCase(), code: code.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    if (bullet || numbered) {
      flush();
      const ordered = !!numbered;
      const last = blocks.at(-1);
      const text = bullet ? bullet[1] : numbered![2];
      if (last?.kind === "list" && last.ordered === ordered) last.items.push(text);
      else
        blocks.push({
          kind: "list",
          ordered,
          start: numbered ? Number(numbered[1]) : 1,
          items: [text],
        });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    // Продолжение пункта списка (строка с отступом)
    const last = blocks.at(-1);
    if (!paragraph.length && last?.kind === "list" && /^\s{2,}\S/.test(line)) {
      last.items[last.items.length - 1] += `\n${line.trim()}`;
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

/** Строчная разметка: `код`, **жирный**, *курсив*, [текст](ссылка) — текстом. */
function inline(text: string, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
  let at = 0;
  let n = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const k = `${key}-${n++}`;
    if (m[1])
      out.push(
        <code
          key={k}
          className="rounded-md bg-(--blk-surface) px-1.5 py-0.5 font-mono text-[0.92em] text-blk-accent"
        >
          {m[1].slice(1, -1)}
        </code>,
      );
    else if (m[2])
      out.push(
        <strong key={k} className="font-semibold text-blk-text">
          {inline(m[2].slice(2, -2), k)}
        </strong>,
      );
    else if (m[3])
      out.push(
        <em key={k} className="italic">
          {inline(m[3].slice(1, -1), k)}
        </em>,
      );
    else if (m[4]) out.push(m[4].slice(1, m[4].indexOf("]")));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

const KEYWORDS = new Set(
  (
    "auto break case catch char class const continue default delete do double else enum explicit " +
    "extern false final float for friend goto if inline int long namespace new nullptr operator " +
    "override private protected public return short signed sizeof static struct switch template this " +
    "throw true try typedef typename union unsigned using virtual void volatile while bool string " +
    "var let function async await import export from of in instanceof typeof null undefined interface " +
    "type extends implements def elif lambda pass None True False and or not is with as yield raise " +
    "except finally print self begin end procedure then var program uses unit record " +
    "select insert update delete where join on group order by values into create table drop alter " +
    "int main include define cout cin endl std"
  ).split(" "),
);

/** Подсветка кода: комментарии, строки, числа, ключевые слова. */
function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re =
    /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|#[^\n]*|--[^\n]*)|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w]*)/g;
  let at = 0;
  let n = 0;
  for (const m of code.matchAll(re)) {
    if (m.index > at) out.push(code.slice(at, m.index));
    const k = n++;
    if (m[1])
      out.push(
        <span key={k} className="text-blk-muted italic">
          {m[1]}
        </span>,
      );
    else if (m[2])
      out.push(
        <span key={k} className="text-emerald-300">
          {m[2]}
        </span>,
      );
    else if (m[3])
      out.push(
        <span key={k} className="text-amber-300">
          {m[3]}
        </span>,
      );
    else if (KEYWORDS.has(m[4]))
      out.push(
        <span key={k} className="text-blk-accent">
          {m[4]}
        </span>,
      );
    else out.push(m[4]);
    at = m.index + m[0].length;
  }
  if (at < code.length) out.push(code.slice(at));
  return out;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Буфер недоступен (нет HTTPS / запрет) — без копирования
    }
  }
  return (
    <div
      data-blink-code
      className="max-w-full min-w-0 overflow-hidden rounded-xl border border-blk-border bg-[#0d0d11]"
    >
      <div className="flex items-center justify-between border-b border-blk-border px-3 py-1.5 text-sm text-blk-muted">
        <span className="font-mono">{lang || "code"}</span>
        <button
          type="button"
          onClick={() => void copy()}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 active:text-blk-accent hover:text-blk-text"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? tr("common.blink_md.copied") : tr("common.blink_md.copy")}
        </button>
      </div>
      {/* Перенос длинных строк: на 390 px блок не шире пузыря (без прокрутки вбок) */}
      <pre
        data-selectable
        className="px-3 py-2.5 font-mono text-sm leading-relaxed whitespace-pre-wrap text-[#e6e8f0] [overflow-wrap:anywhere]"
      >
        <code>{highlight(code)}</code>
      </pre>
    </div>
  );
}

const HEADING_CLASS = [
  "",
  "text-lg font-semibold",
  "text-base font-semibold",
  "text-[15px] font-semibold",
  "text-sm font-semibold",
  "text-sm font-semibold",
  "text-sm font-semibold",
];

/** Ответ ИИ с разметкой. */
export function BlinkMarkdown({ text }: { text: string }) {
  const blocks = parseMarkdown(text);
  return (
    <div data-blink-md className="flex min-w-0 flex-col gap-2.5 text-sm leading-relaxed">
      {blocks.map((b, i) => {
        if (b.kind === "heading")
          return (
            <p key={i} role="heading" aria-level={Math.min(6, b.level + 1)} className={`${HEADING_CLASS[b.level]} mt-1 text-blk-text`}>
              {inline(b.text, `h${i}`)}
            </p>
          );
        if (b.kind === "code") return <CodeBlock key={i} lang={b.lang} code={b.code} />;
        if (b.kind === "list") {
          const List = b.ordered ? "ol" : "ul";
          return (
            <List
              key={i}
              start={b.ordered ? b.start : undefined}
              className={`flex flex-col gap-1 pl-5 ${b.ordered ? "list-decimal marker:text-blk-muted" : "list-disc marker:text-blk-accent"}`}
            >
              {b.items.map((item, j) => (
                <li key={j} className="pl-0.5 whitespace-pre-line [overflow-wrap:anywhere]">
                  {inline(item, `l${i}-${j}`)}
                </li>
              ))}
            </List>
          );
        }
        return (
          <p key={i} className="whitespace-pre-line [overflow-wrap:anywhere]">
            {inline(b.text, `p${i}`)}
          </p>
        );
      })}
    </div>
  );
}
