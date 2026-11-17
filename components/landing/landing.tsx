import "@/app/glass.css";
import { Menu } from "lucide-react";
import type { CSSProperties } from "react";
import { GlassZone } from "@/components/glass/zone";
import { ACCENTS } from "@/lib/data/institution";
import {
  LANDING_ACCENT,
  LANDING_HREF,
  LANDING_LANGS,
  LANG_LABEL,
  type LandingLang,
} from "./config";
import { landingDisplay } from "./fonts";
import { LandingFx } from "./landing-fx";
import {
  Brand,
  Cta,
  Faq,
  Founder,
  Hero,
  Problem,
  Roles,
  Security,
  Start,
  Unique,
  Video,
} from "./sections";
import { type LandingTr, landingTr } from "./text";
import s from "./landing.module.css";

/** Словесный знак: точка круглая, рисуется не шрифтом. */
function Wordmark() {
  return (
    <span role="img" aria-label="Blvck.App" className={s.mark}>
      <span aria-hidden>Blvck</span>
      <i aria-hidden />
      <span aria-hidden className={s.markApp}>
        App
      </span>
    </span>
  );
}

/** Языки — обычные ссылки: <html lang> и шрифты страницы ставит сервер. */
function LangSwitch({ lang, label }: { lang: LandingLang; label: string }) {
  return (
    <nav aria-label={label} className={s.lang}>
      {LANDING_LANGS.map((l) => (
        <a
          key={l}
          href={LANDING_HREF[l]}
          hrefLang={l}
          lang={l}
          aria-current={l === lang ? "page" : undefined}
        >
          {LANG_LABEL[l]}
        </a>
      ))}
    </nav>
  );
}

function Header({ lang, tr }: { lang: LandingLang; tr: LandingTr }) {
  const links = [
    ["#roles", tr("landing.nav.roles")],
    ["#unique", tr("landing.nav.unique")],
    ["#security", tr("landing.nav.security")],
    ["#start", tr("landing.nav.start")],
    ["#faq", tr("landing.nav.faq")],
  ].map(([href, label]) => (
    <a key={href} href={href}>
      {label}
    </a>
  ));
  const langLabel = tr("landing.nav.lang_label");
  return (
    <header className={s.header}>
      <div className={s.bar}>
        <a href="#top" aria-label={tr("landing.nav.home")} className={s.home}>
          <Wordmark />
        </a>
        <nav aria-label={tr("landing.nav.sections_label")} className={s.nav}>
          {links}
        </nav>
        <div className={s.actions}>
          <span className={s.wide}>
            <LangSwitch lang={lang} label={langLabel} />
          </span>
          <a href="/login" className={`${s.btn} ${s.btnGlass} ${s.btnSm}`}>
            {tr("landing.nav.login")}
          </a>
          <a
            href="#contacts"
            className={`${s.btn} ${s.btnPrimary} ${s.btnSm} ${s.wide}`}
          >
            {tr("landing.nav.contact")}
          </a>
          <details className={s.menu} data-menu>
            <summary aria-label={tr("landing.nav.menu")}>
              <Menu aria-hidden className="size-5" />
            </summary>
            <div className={s.menuPanel}>
              <nav aria-label={tr("landing.nav.sections_label")}>{links}</nav>
              <LangSwitch lang={lang} label={langLabel} />
              <a href="#contacts" className={`${s.btn} ${s.btnPrimary}`}>
                {tr("landing.nav.contact")}
              </a>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}

function Footer({ lang, tr }: { lang: LandingLang; tr: LandingTr }) {
  return (
    <footer className={s.footer}>
      <div>
        <Wordmark />
        <p>{tr("landing.footer.tagline")}</p>
      </div>
      <div className={s.footerSide}>
        <LangSwitch lang={lang} label={tr("landing.nav.lang_label")} />
        <a href="/login">{tr("landing.nav.login")}</a>
        <span>© 2026 Blvck.App</span>
      </div>
    </footer>
  );
}

/**
 * Лендинг: серверный рендер в стеклянной зоне кабинетов. Акцент фирменный,
 * даже если в браузере сохранён личный акцент аккаунта. fontClass — шрифт
 * казахских букв, только у /kk.
 */
export function Landing({
  lang,
  fontClass = "",
}: {
  lang: LandingLang;
  fontClass?: string;
}) {
  const tr = landingTr(lang);
  const accent = ACCENTS[LANDING_ACCENT];
  return (
    <div
      className="contents"
      style={
        {
          "--color-blk-accent": accent.accent,
          "--blk-accent-hover": accent.hover,
          "--blk-accent-deep": accent.deep,
        } as CSSProperties
      }
    >
      <GlassZone>
        <div
          className={`${s.root} ${landingDisplay.variable} ${fontClass}`}
          lang={lang}
          data-landing
          data-selectable
        >
          <LandingFx />
          <Header lang={lang} tr={tr} />
          <main id="top">
            <Hero tr={tr} />
            <Problem tr={tr} />
            <Roles tr={tr} />
            <Unique tr={tr} />
            <Brand tr={tr} lang={lang} />
            <Security tr={tr} />
            <Start tr={tr} />
            <Founder tr={tr} />
            <Video tr={tr} />
            <Faq tr={tr} />
            <Cta tr={tr} />
          </main>
          <Footer lang={lang} tr={tr} />
        </div>
      </GlassZone>
    </div>
  );
}
