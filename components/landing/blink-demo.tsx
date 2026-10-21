import { ArrowUp, Mic, Sparkles } from "lucide-react";
import type { LandingText } from "./content";
import s from "./landing.module.css";

/**
 * Мини-демо Blink: студент просит ответы на тест → Blink «печатает» →
 * вежливый отказ (дословно R3 из lib/blink/refusals.ts) и предложения
 * разобрать тему. Один CSS-цикл, играет, пока видно.
 */
export function BlinkDemo({ t }: { t: LandingText["blink"]["demo"] }) {
  return (
    <div className={s.blinkStage} data-play role="img" aria-label={t.label}>
      <div className={s.chatPhone}>
        <div className={s.phoneScreen}>
          <div className={s.island} />
          <div className="flex items-center gap-3 border-b border-white/[0.06] px-4 pt-12 pb-3">
            <span className={s.blinkAvatar}>
              <Sparkles className="size-4" />
            </span>
            <span>
              <span className="block text-[15px] font-semibold text-[#f3f3f5]">
                {t.name}
              </span>
              <span className="block text-[12px] text-[#8a8a93]">
                {t.status}
              </span>
            </span>
          </div>

          <div className="flex flex-col gap-3 px-3.5 pt-4">
            <p className={s.userBubble}>
              <span className={s.userText}>{t.question}</span>
            </p>
            {/* «Печатает…» и ответ — в одной ячейке: место под ответ занято сразу */}
            <div className={s.replySlot}>
              <span className={s.typing} aria-hidden>
                <i />
                <i />
                <i />
              </span>
              <div className={s.blinkBubble}>
                <span className={s.aiBadge}>
                  <Sparkles className="size-3" /> {t.ai}
                </span>
                <p className={s.blinkText}>{t.answer}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {t.chips.map((c, i) => (
                <span
                  key={c}
                  className={s.chip}
                  style={{ animationDelay: `${i * 0.25}s` }}
                >
                  {c}
                </span>
              ))}
            </div>
          </div>

          <div className={s.chatInput}>
            <span className="min-w-0 flex-1 truncate text-[13px] text-[#6f6f78]">
              {t.input}
            </span>
            <Mic className="size-4 text-[#6f6f78]" />
            <span className={s.sendBtn}>
              <ArrowUp className="size-3.5" strokeWidth={2.5} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
