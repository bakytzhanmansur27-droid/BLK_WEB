import Link from "next/link";
import { ArrowRight, AtSign, Mail, MessageCircle, Send } from "lucide-react";
import type { ReactNode } from "react";
import { CONTACTS, EMAIL_HREF } from "@/lib/contacts";
import { AiDemo } from "./ai-demo";
import { BlinkDemo } from "./blink-demo";
import {
  LANDING,
  LANDING_CONTACT,
  LANDING_HREF,
  type LandingLang,
  type LandingText,
} from "./content";
import { Features } from "./features";
import { FounderPhoto } from "./founder-photo";
import { landingLatin } from "./fonts";
import { LandingFx } from "./landing-fx";
import { QrDemo } from "./qr-demo";
import { Silk } from "./silk";
import s from "./landing.module.css";

/** Словесный знак «Blvck.App»: металлический перелив, точка — круглая. */
function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Blvck.App"
      className={`${s.wordmark} ${className}`}
    >
      <span aria-hidden className={s.metal}>
        Blvck
      </span>
      <span aria-hidden className={s.dot} />
      <span aria-hidden className={`${s.metal} ${s.metalRose}`}>
        App
      </span>
    </span>
  );
}

/** Переключатель языка: оба адреса — лендинг, поэтому next/link (без перезагрузки). */
function LangSwitch({ lang, label }: { lang: LandingLang; label: string }) {
  return (
    <nav aria-label={label} className={s.langSwitch}>
      {(["ru", "kk"] as const).map((l) => (
        <Link
          key={l}
          href={LANDING_HREF[l]}
          hrefLang={l}
          lang={l}
          aria-current={l === lang ? "page" : undefined}
          className={l === lang ? s.langActive : undefined}
        >
          {l === "ru" ? "RU" : "KZ"}
        </Link>
      ))}
    </nav>
  );
}

/** Заголовок секции: строка + металлическая строка */
function Title({ lines, id }: { lines: string[]; id: string }) {
  return (
    <h2 id={id} className={s.h2}>
      {lines[0]}
      <br />
      <span className={s.titleMetal}>{lines[1]}</span>
    </h2>
  );
}

/**
 * Секция с мини-демо: вводный текст, демо, факты. На десктопе — две колонки
 * (reverse — демо слева), на телефоне демо сразу после вводного текста.
 */
function DemoSection({
  id,
  kicker,
  title,
  lead,
  facts,
  demo,
  reverse = false,
}: {
  id: string;
  kicker: string;
  title: string[];
  lead: string;
  facts: { title: string; text: string }[];
  demo: ReactNode;
  reverse?: boolean;
}) {
  return (
    <section id={id} className={s.section} aria-labelledby={`${id}-title`}>
      <div className={`${s.sectionGrid} ${reverse ? s.sectionReverse : ""}`}>
        <div className={s.areaIntro} data-reveal>
          <p className={s.kicker}>{kicker}</p>
          <Title id={`${id}-title`} lines={title} />
          <p className={s.lead}>{lead}</p>
        </div>
        <div
          className={s.areaDemo}
          data-reveal
          style={{ transitionDelay: "120ms" }}
        >
          {demo}
        </div>
        <ol className={`${s.areaFacts} ${s.facts}`}>
          {facts.map((f, i) => (
            <li
              key={f.title}
              className={s.fact}
              data-reveal
              style={{ transitionDelay: `${i * 90}ms` }}
            >
              <span className={s.factNum} aria-hidden>
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="text-[16px] font-medium text-[#f3f3f5]">
                  {f.title}
                </h3>
                <p className="mt-1 text-[15px] leading-relaxed text-[#9a9aa3]">
                  {f.text}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Ссылки на контакты (lib/contacts.ts); внешние — в новой вкладке. */
function ContactLinks({
  t,
  className = "",
}: {
  t: LandingText["contacts"];
  className?: string;
}) {
  const items = [
    { Icon: Mail, name: t.email, label: CONTACTS.email, href: EMAIL_HREF },
    { Icon: MessageCircle, name: t.whatsapp, ...CONTACTS.whatsapp },
    { Icon: Send, name: t.telegram, ...CONTACTS.telegram },
    { Icon: AtSign, name: t.instagram, ...CONTACTS.instagram },
  ];
  return (
    <ul aria-label={t.listLabel} className={`${s.contactList} ${className}`}>
      {items.map(({ Icon, name, label, href }) => (
        <li key={name}>
          <a
            href={href}
            {...(href.startsWith("mailto:")
              ? {}
              : { target: "_blank", rel: "noopener noreferrer" })}
            className={s.contactLink}
          >
            <Icon aria-hidden className="size-[18px] shrink-0 text-[#e2a8b8]" />
            <span className="min-w-0">
              <span className={s.contactName}>{name}</span>
              <span className={s.contactValue}>{label}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function formatStat(value: number, decimals: number, lang: LandingLang) {
  return value.toLocaleString(lang === "kk" ? "kk-KZ" : "ru-RU", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * fontClass — className шрифта Montserrat страницы (переменная
 * --font-landing-cyrillic): подмножества у ru и kk разные.
 */
export function Landing({
  lang,
  fontClass,
}: {
  lang: LandingLang;
  fontClass: string;
}) {
  const t = LANDING[lang];
  const primary = LANDING_CONTACT
    ? { href: LANDING_CONTACT.href, label: LANDING_CONTACT.label[lang] }
    : { href: "/login", label: t.hero.primary };

  return (
    <div
      className={`${s.root} ${landingLatin.variable} ${fontClass}`}
      lang={lang}
      data-landing
    >
      <LandingFx />
      <div aria-hidden className={s.grain} />
      <div aria-hidden className={s.cursorGlow} data-cursor-glow />

      <header className={s.nav}>
        <a
          href="#top"
          className="flex shrink-0 items-center"
          aria-label={t.nav.home}
        >
          <Wordmark className="text-[22px]" />
        </a>
        <nav
          aria-label={t.nav.sectionsLabel}
          className="hidden items-center gap-7 lg:flex"
        >
          {t.nav.sections.map(([label, href]) => (
            <a key={href} href={href} className={s.navLink}>
              {label}
            </a>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <LangSwitch lang={lang} label={t.nav.langLabel} />
          <a href="/login" className={`${s.btn} ${s.btnGlass} ${s.btnSm}`}>
            {t.nav.login}
          </a>
        </div>
      </header>

      <main id="top">
        {/* ── Hero: текст виден с первого кадра, анимация — только сдвиг ── */}
        <section className={s.hero} aria-labelledby="hero-title">
          <Silk />
          <div className={s.heroInner}>
            <p className={`${s.eyebrow} ${s.rise}`}>
              <span className={s.eyebrowDot} />
              {t.hero.eyebrow}
            </p>

            <div className={`${s.plate} ${s.rise}`}>
              <span aria-hidden className={s.plateSheen} />
              <Wordmark className={s.plateMark} />
              <span className={s.plateRule} aria-hidden />
              <span className={s.plateCaption}>{t.hero.caption}</span>
            </div>

            <h1 id="hero-title" className={`${s.heroTitle} ${s.rise}`}>
              {t.hero.title[0]}
              <br />
              <span className={s.titleMetal}>{t.hero.title[1]}</span>
            </h1>

            <p className={`${s.heroLead} ${s.rise}`}>{t.hero.lead}</p>

            <div className={`${s.heroCtas} ${s.rise}`}>
              <a
                href={primary.href}
                className={`${s.btn} ${s.btnMetal}`}
                data-magnetic
              >
                <span>{primary.label}</span>
                <ArrowRight className="size-4" />
              </a>
              <a
                href="#features"
                className={`${s.btn} ${s.btnGlass}`}
                data-magnetic
              >
                {t.hero.secondary}
              </a>
            </div>
          </div>

          <ul className={s.heroRoles} aria-label={t.hero.rolesLabel}>
            {t.hero.roles.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>

        {/* ── Возможности ───────────────────────────────────── */}
        <section
          id="features"
          className={s.section}
          aria-labelledby="features-title"
        >
          <div className={s.sectionHead} data-reveal>
            <p className={s.kicker}>{t.features.kicker}</p>
            <Title id="features-title" lines={t.features.title} />
          </div>
          <Features t={t.features} />
        </section>

        <DemoSection
          id="attendance"
          kicker={t.attendance.kicker}
          title={t.attendance.title}
          lead={t.attendance.lead}
          facts={t.attendance.facts}
          demo={<QrDemo t={t.attendance.demo} />}
        />
        <DemoSection
          id="ai"
          kicker={t.ai.kicker}
          title={t.ai.title}
          lead={t.ai.lead}
          facts={t.ai.facts}
          demo={<AiDemo t={t.ai.demo} />}
          reverse
        />
        <DemoSection
          id="blink"
          kicker={t.blink.kicker}
          title={t.blink.title}
          lead={t.blink.lead}
          facts={t.blink.facts}
          demo={<BlinkDemo t={t.blink.demo} />}
        />

        {/* ── Нагрузка: счётчики «добегают» при прокрутке ───── */}
        <section id="scale" className={s.section} aria-labelledby="scale-title">
          <div className={s.sectionHead} data-reveal>
            <p className={s.kicker}>{t.scale.kicker}</p>
            <Title id="scale-title" lines={t.scale.title} />
            <p className={`${s.lead} mx-auto`}>{t.scale.lead}</p>
          </div>
          <dl className={s.stats}>
            {t.scale.stats.map((st, i) => (
              <div
                key={st.label}
                className={s.stat}
                data-reveal
                style={{ transitionDelay: `${i * 90}ms` }}
              >
                <dt className={s.statLabel}>{st.label}</dt>
                <dd className={s.statValue}>
                  {/* Без JS и при reduced-motion — сразу итог */}
                  <span
                    data-count={st.value}
                    data-decimals={st.decimals ?? 0}
                    data-locale={lang === "kk" ? "kk-KZ" : "ru-RU"}
                  >
                    {formatStat(st.value, st.decimals ?? 0, lang)}
                  </span>
                  {st.suffix}
                </dd>
                <dd className={s.statNote}>{st.note}</dd>
              </div>
            ))}
          </dl>
          <p className={s.footnote}>{t.scale.footnote}</p>
        </section>

        {/* ── Финальный призыв ─────────────────────────────── */}
        {/* ── Основатель ───────────────────────────────────── */}
        <section
          id="founder"
          className={s.section}
          aria-labelledby="founder-title"
        >
          <div className={s.founder} data-reveal>
            <FounderPhoto monogram={t.founder.monogram} name={t.founder.name} />
            <div className={s.founderBody}>
              <h2 id="founder-title" className={s.kicker}>
                {t.founder.title}
              </h2>
              <p className={s.founderName}>{t.founder.name}</p>
              <p className={s.founderRole}>{t.founder.role}</p>
              <p className={s.founderText}>{t.founder.text}</p>
              <ContactLinks t={t.contacts} />
            </div>
          </div>
        </section>

        <section
          id="contacts"
          className={s.section}
          aria-labelledby="contacts-title"
        >
          <div className={`${s.startPanel}`} data-reveal>
            <Silk compact />
            <p className={s.kicker}>{t.contacts.kicker}</p>
            <h2 id="contacts-title" className={s.h2}>
              {t.contacts.title[0]}
              <br />
              <span className={s.titleMetal}>{t.contacts.title[1]}</span>
            </h2>
            <p className={`${s.lead} mx-auto`}>{t.contacts.text}</p>
            <ContactLinks t={t.contacts} className="mt-9" />
            <a
              href="/login"
              className={`${s.btn} ${s.btnGlass} ${s.btnSm} mt-8`}
            >
              {t.contacts.login}
            </a>
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className={s.footerInner}>
          <div>
            <Wordmark className="text-[20px]" />
            <p className="mt-3 max-w-xs text-[14px] text-[#8a8a93]">
              {t.footer.tagline}
            </p>
          </div>
          <div className="flex items-center gap-5 text-[14px]">
            <LangSwitch lang={lang} label={t.nav.langLabel} />
            <a href="/login" className={s.navLink}>
              {t.footer.login}
            </a>
          </div>
        </div>
        <p className="mx-auto mt-10 max-w-[1200px] text-[13px] text-[#8a8a93]">
          © 2026 Blvck.App
        </p>
      </footer>
    </div>
  );
}
