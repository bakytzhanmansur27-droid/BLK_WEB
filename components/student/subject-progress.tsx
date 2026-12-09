import {
  gradeScale,
  maxGpa,
  formatShortDate,
  GRADE_PART_LABEL,
  GRADE_PARTS,
  letter,
  SCORE_KIND_LABEL,
  type SubjectResult,
} from "@/lib/data";
import { tr } from "@/lib/i18n";

/** Сводка по предмету: итог с буквой, иначе текущий средний балл. */
export function SubjectScore({ result }: { result: SubjectResult }) {
  if (result.final !== null)
    return (
      <span className="shrink-0 tabular-nums">
        <span className="text-blk-muted">{result.final}</span>{" "}
        <span className="font-semibold text-blk-accent">
          {letter(result.final).letter}
        </span>
      </span>
    );
  if (result.current !== null)
    return (
      <span
        className="shrink-0 text-right tabular-nums"
        title={tr("common.student_subject_progress.tekuschiy_sredniy_ball_za_zanyatiya")}
      >
        <span className="font-semibold">{result.current}</span>
        <span className="block text-xs leading-tight text-blk-muted">
          {tr("common.student_subject_progress.tekuschiy_sredniy")}
        </span>
      </span>
    );
  return <span className="shrink-0 text-blk-muted">—</span>;
}

/** Детали: РК1/РК2/экзамен (если выставлены) и баллы — что, балл, дата. */
export function ScoreDetails({ result }: { result: SubjectResult }) {
  const graded = GRADE_PARTS.filter((p) => result[p] !== null);
  return (
    <div className="flex flex-col gap-2">
      {graded.length > 0 && (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {GRADE_PARTS.map((p) => (
            <span
              key={p}
              className="rounded-full border border-blk-border px-2.5 py-0.5 text-[#c9c9cf]"
            >
              {GRADE_PART_LABEL[p]}:{" "}
              <span className="font-semibold text-blk-text tabular-nums">
                {result[p] ?? "—"}
              </span>
            </span>
          ))}
        </div>
      )}
      {result.items.length ? (
        <ul className="flex flex-col">
          {result.items.map((item, i) => (
            <li
              key={`${item.kind}:${item.title}:${item.date}:${i}`}
              className="flex items-center gap-3 py-1.5 text-xs"
            >
              <span className="w-14 shrink-0 text-blk-muted tabular-nums">
                {formatShortDate(item.date)}
              </span>
              <span className="min-w-0 flex-1 truncate text-[#c9c9cf]">
                <span className="text-blk-muted">
                  {SCORE_KIND_LABEL[item.kind]} ·{" "}
                </span>
                {item.title}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">
                {item.score}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-blk-muted">
          {tr("common.student_subject_progress.ballov_za_zanyatiya_zadaniya_i")}
        </p>
      )}
    </div>
  );
}

/** Цвет буквы/балла: A — зелёный, B — акцент, C — янтарь, ниже — красный. */
/**
 * Цвет буквы — по её GPA относительно максимума шкалы учреждения (буквы
 * могут быть любые): A/A- — зелёный, B — акцент, C — жёлтый, ниже — красный.
 */
export function letterColor(l: string) {
  const points = gradeScale().find((r) => r.letter === l)?.points ?? 0;
  const ratio = points / maxGpa();
  if (ratio >= 0.9)
    return "text-emerald-300 bg-emerald-400/10 border-emerald-400/20";
  if (ratio >= 0.6)
    return "text-blk-accent bg-blk-accent/10 border-blk-accent/25";
  if (ratio >= 0.4) return "text-amber-300 bg-amber-400/10 border-amber-400/20";
  return "text-[#ff8a94] bg-[#ff5c6c]/10 border-[#ff5c6c]/20";
}

export const GPA_PENDING = () => tr("common.student_subject_progress.poyavitsya_posle_pervoy_itogovoy_ocenki");
