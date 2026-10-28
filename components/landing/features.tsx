import {
  Bell,
  CalendarClock,
  ClipboardCheck,
  FileText,
  PlayCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import { ACCENTS } from "@/lib/data/institution";
import type { LandingText } from "./content";
import s from "./landing.module.css";

/**
 * Bento «Возможности»: стеклянные карточки разного размера. Вместо иконок
 * в кружках — мини-визуалы из HTML/CSS. Свечение рамки — под мышью
 * (--mx/--my из LandingFx), на сенсорных экранах — когда карточка видна
 * (data-playing).
 */
function Card({
  area,
  title,
  text,
  children,
  delay = 0,
}: {
  area: string;
  title: string;
  text: string;
  children?: ReactNode;
  delay?: number;
}) {
  return (
    <article
      className={`${s.card} ${area}`}
      data-reveal
      data-play
      data-glow
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
      <div className={s.cardBody}>
        <h3 className="text-[18px] font-semibold text-[#f3f3f5]">{title}</h3>
        <p className="mt-2 text-[15px] leading-relaxed text-[#9a9aa3]">
          {text}
        </p>
      </div>
    </article>
  );
}

/** Сетка недели: пары как плашки, одна — с накладкой */
function ScheduleArt({ t }: { t: LandingText["features"]["schedule"] }) {
  const cells: Record<string, "a" | "b" | "c" | "x"> = {
    "0-0": "a",
    "0-1": "b",
    "1-1": "c",
    "1-2": "a",
    "2-0": "b",
    "2-2": "x",
    "3-0": "c",
    "3-1": "a",
    "4-1": "b",
    "4-2": "c",
  };
  return (
    <div className={s.schedArt} aria-hidden>
      <div className={s.schedGrid}>
        {t.days.map((d, day) => (
          <div key={d} className="grid gap-2">
            <span className="text-center text-[12px] text-[#6f6f78]">{d}</span>
            {[0, 1, 2].map((slot) => {
              const kind = cells[`${day}-${slot}`];
              return (
                <span
                  key={slot}
                  className={`${s.schedCell} ${kind ? s[`sched_${kind}`] : ""}`}
                />
              );
            })}
          </div>
        ))}
      </div>
      <span className={s.schedConflict}>
        <CalendarClock className="size-3.5" /> {t.conflict}
      </span>
    </div>
  );
}

function GradesArt({ t }: { t: LandingText["features"]["grades"] }) {
  const values = ["88", "93", "91", "91"];
  return (
    <div className={s.gradeArt} aria-hidden>
      <div className="flex items-end gap-3">
        <span className={s.bigWord}>A−</span>
        <span className="pb-1.5 text-[13px] text-[#8a8a93]">GPA 3,67</span>
      </div>
      <div className={s.gradeRow}>
        {t.row.map((label, i) => (
          <span key={label} className={i === 3 ? s.gradeFinal : s.gradeCell}>
            <span className="truncate text-[12px] text-[#8a8a93]">{label}</span>
            <span
              className={
                i === 3 ? s.gradeBig : "text-[17px] font-medium text-[#e4e4e8]"
              }
            >
              {values[i]}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function NotifyArt({ t }: { t: LandingText["features"]["notify"] }) {
  return (
    <div className={s.notifyArt} aria-hidden>
      {t.items.map((item, i) => (
        <span
          key={item}
          className={s.toast}
          style={{ transitionDelay: `${200 + i * 160}ms` }}
        >
          <span className={s.toastIcon}>
            <Bell className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1 truncate text-[13px] text-[#e4e4e8]">
            {item}
          </span>
          <span className="text-[11px] text-[#6f6f78]">{t.now}</span>
        </span>
      ))}
    </div>
  );
}

/** Модуль курса: файл, видео, задание */
function ModulesArt({ items }: { items: string[] }) {
  const icons = [FileText, PlayCircle, ClipboardCheck];
  return (
    <div className={s.notifyArt} aria-hidden>
      {items.map((item, i) => {
        const Icon = icons[i];
        return (
          <span
            key={item}
            className={s.toast}
            style={{ transitionDelay: `${200 + i * 160}ms` }}
          >
            <span className={s.toastIcon}>
              <Icon className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] text-[#e4e4e8]">
              {item}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function BarsArt({ caption }: { caption: string }) {
  const bars = [82, 88, 79, 91, 86, 94, 90];
  return (
    <div className={s.barsArt} aria-hidden>
      <div className={s.bars}>
        {bars.map((v, i) => (
          <span
            key={i}
            className={s.bar}
            style={{ height: `${v - 55}%`, transitionDelay: `${i * 60}ms` }}
          />
        ))}
      </div>
      <span className="text-[12px] text-[#6f6f78]">{caption}</span>
    </div>
  );
}

function BigWord({ children }: { children: ReactNode }) {
  return (
    <span className={s.bigWord} aria-hidden>
      {children}
    </span>
  );
}

export function Features({ t }: { t: LandingText["features"] }) {
  return (
    <div className={s.bento}>
      <Card area={s.bSchedule} title={t.schedule.title} text={t.schedule.text}>
        <ScheduleArt t={t.schedule} />
      </Card>
      <Card
        area={s.bGrades}
        title={t.grades.title}
        text={t.grades.text}
        delay={80}
      >
        <GradesArt t={t.grades} />
      </Card>
      <Card
        area={s.bTests}
        title={t.tests.title}
        text={t.tests.text}
        delay={160}
      >
        <BigWord>
          <span className={s.shuffle}>
            <span>3</span>
            <span>1</span>
            <span>4</span>
            <span>2</span>
          </span>
        </BigWord>
      </Card>
      <Card area={s.bNotify} title={t.notify.title} text={t.notify.text}>
        <NotifyArt t={t.notify} />
      </Card>
      <Card
        area={s.bAnalytics}
        title={t.analytics.title}
        text={t.analytics.text}
        delay={80}
      >
        <BarsArt caption={t.analytics.caption} />
      </Card>
      <Card area={s.bPwa} title={t.pwa.title} text={t.pwa.text}>
        <BigWord>PWA</BigWord>
      </Card>
      <Card
        area={s.bSecurity}
        title={t.security.title}
        text={t.security.text}
        delay={80}
      >
        <BigWord>2FA</BigWord>
      </Card>
      <Card
        area={s.bBrand}
        title={t.brand.title}
        text={t.brand.text}
        delay={160}
      >
        <span className={s.swatches} aria-hidden>
          {Object.entries(ACCENTS).map(([id, a]) => (
            <span key={id} style={{ background: a.accent }} />
          ))}
        </span>
      </Card>
      <Card area={s.bModules} title={t.modules.title} text={t.modules.text}>
        <ModulesArt items={t.modules.items} />
      </Card>
      <Card
        area={s.bReports}
        title={t.reports.title}
        text={t.reports.text}
        delay={80}
      >
        <BigWord>XLSX</BigWord>
      </Card>
    </div>
  );
}
