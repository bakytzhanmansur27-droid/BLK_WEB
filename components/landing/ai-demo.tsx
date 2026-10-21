import { Check, FileText, Sparkles } from "lucide-react";
import type { CSSProperties } from "react";
import type { LandingText } from "./content";
import s from "./landing.module.css";

/**
 * Мини-демо «Создать с ИИ»: файл лекции падает в окно → прогресс чтения →
 * вопросы проявляются, варианты — по очереди, правильный подсвечивается.
 * Один CSS-цикл; очередь — сдвиг animation-delay (--d), играет, пока видно.
 */
const delay = (sec: number) => ({ "--d": `${sec}s` }) as CSSProperties;

function Options({
  options,
  start,
  correct,
}: {
  options: string[];
  start: number;
  correct: number;
}) {
  return (
    <ul className="mt-3 grid gap-2 sm:grid-cols-2">
      {options.map((o, i) => (
        <li
          key={o}
          style={delay(start + i * 0.2)}
          className={`${s.aiOption} ${i === correct ? s.aiCorrect : ""}`}
        >
          <span className={s.aiMark}>{String.fromCharCode(65 + i)}</span>
          <span className="min-w-0">{o}</span>
        </li>
      ))}
    </ul>
  );
}

export function AiDemo({ t }: { t: LandingText["ai"]["demo"] }) {
  return (
    <div className={s.aiStage} data-play role="img" aria-label={t.label}>
      <div className={`${s.glass} ${s.aiWindow}`}>
        <div className="flex items-center gap-2.5 border-b border-white/[0.06] px-5 py-4">
          <Sparkles className="size-4 text-[#e2a8b8]" />
          <span className="text-[15px] font-medium text-[#f3f3f5]">
            {t.window}
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <div className={s.aiZone}>
            <span className={s.aiZoneHint}>{t.drop}</span>
            <div className={s.aiFile}>
              <span className={s.aiFileIcon}>
                <FileText className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] text-[#f3f3f5]">
                  {t.file}
                </span>
                <span className="block text-[12px] text-[#8a8a93]">
                  PDF · {t.size}
                </span>
              </span>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 text-[13px]">
            <span className={s.statusSwap}>
              <span className={s.aiReading}>{t.reading}</span>
              <span className={s.aiReady}>
                <Check className="size-3.5" strokeWidth={3} /> {t.ready}
              </span>
            </span>
          </div>
          <div className={s.aiTrack}>
            <span className={s.aiBar} />
          </div>

          <div className="mt-5 grid gap-3">
            <div className={s.aiQuestion}>
              <p className={s.aiQ} style={delay(0)}>
                <span className={s.aiNum}>1</span>
                {t.q1}
              </p>
              <Options options={t.q1Options} start={0.5} correct={0} />
            </div>
            <div className={`${s.aiQuestion} ${s.aiQuestionFade}`}>
              <p className={s.aiQ} style={delay(1.6)}>
                <span className={s.aiNum}>2</span>
                {t.q2}
              </p>
              <Options options={t.q2Options} start={2} correct={0} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
