import { SUPPORT_EMAIL } from "@/lib/data/profile";
import { lazyList, tr } from "@/lib/i18n";

/** Разделы соглашения: ключи «common.terms.*» (ru, kk, en). */
const SECTIONS = lazyList(() => [
  {
    title: tr("common.terms.s1_title"),
    items: [
      tr("common.terms.s1_1"),
      tr("common.terms.s1_2"),
      tr("common.terms.s1_3"),
    ],
  },
  {
    title: tr("common.terms.s2_title"),
    items: [
      tr("common.terms.s2_1"),
      tr("common.terms.s2_2"),
      tr("common.terms.s2_3"),
      tr("common.terms.s2_4"),
      tr("common.terms.s2_5"),
      tr("common.terms.s2_6"),
    ],
  },
  {
    title: tr("common.terms.s3_title"),
    items: [
      tr("common.terms.s3_1"),
      tr("common.terms.s3_2"),
      tr("common.terms.s3_3"),
      tr("common.terms.s3_4"),
      tr("common.terms.s3_5"),
      tr("common.terms.s3_6"),
    ],
  },
  {
    title: tr("common.terms.s4_title"),
    items: [
      tr("common.terms.s4_1"),
      tr("common.terms.s4_2"),
      tr("common.terms.s4_3"),
      tr("common.terms.s4_4"),
      tr("common.terms.s4_5"),
      tr("common.terms.s4_6"),
    ],
  },
  {
    title: tr("common.terms.s5_title"),
    items: [
      tr("common.terms.s5_1"),
      tr("common.terms.s5_2"),
      tr("common.terms.s5_3"),
      tr("common.terms.s5_4"),
      tr("common.terms.s5_5"),
    ],
  },
  {
    title: tr("common.terms.s6_title"),
    items: [
      tr("common.terms.s6_1"),
      tr("common.terms.s6_2"),
      tr("common.terms.s6_3"),
      tr("common.terms.s6_4"),
    ],
  },
  {
    title: tr("common.terms.s7_title"),
    items: [tr("common.terms.s7_1"), tr("common.terms.s7_2")],
  },
  {
    title: tr("common.terms.s8_title"),
    items: [
      tr("common.terms.s8_1"),
      tr("common.terms.s8_2", { email: SUPPORT_EMAIL }),
    ],
  },
]);

/**
 * Текст пользовательского соглашения: нумерованные разделы и пункты. Один
 * и тот же на экране принятия (TermsGate) и в настройках (TermsEntry).
 */
export function TermsDocument() {
  return (
    <ol className="flex flex-col gap-6 text-sm leading-relaxed">
      {SECTIONS.map((section, i) => (
        <li key={section.title}>
          <h3 className="text-base font-medium text-blk-text">
            {i + 1}. {section.title}
          </h3>
          <ol className="mt-2.5 flex flex-col gap-2">
            {section.items.map((item, j) => (
              <li key={j} className="flex gap-2.5">
                <span className="shrink-0 text-blk-muted tabular-nums">
                  {i + 1}.{j + 1}.
                </span>
                <span
                  data-selectable
                  className="min-w-0 text-blk-text/90 [overflow-wrap:anywhere]"
                >
                  {item}
                </span>
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ol>
  );
}
