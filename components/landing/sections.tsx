import {
  ArrowRight,
  AtSign,
  Bot,
  Building2,
  Check,
  ChevronDown,
  Database,
  FlaskConical,
  Mail,
  MapPin,
  MessageCircle,
  Send,
  ShieldCheck,
  Smartphone,
  UserPlus,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { type CSSProperties, Fragment, type ReactNode } from "react";
import { Glass, GlassLabel } from "@/components/glass/glass";
import { StatusBadge } from "@/components/glass/status-badge";
import { CONTACTS, EMAIL_HREF } from "@/lib/contacts";
import { ACCENT_IDS, ACCENTS } from "@/lib/data/institution";
import { youtubeId } from "@/lib/data/modules";
import { LOCALE_NAMES } from "@/lib/i18n/config";
import { AccentDemo } from "./accent-demo";
import {
  LANDING_HREF,
  LANDING_INSTAGRAM_URL,
  LANDING_LANGS,
  LANDING_SHOW_WHATSAPP,
  LANDING_VIDEO_URL,
  type LandingLang,
} from "./config";
import {
  AdminSchedule,
  AiMock,
  BlinkMock,
  CertMock,
  GradeHint,
  HomeApp,
  PayMock,
  Phone,
  QrMock,
  StudentGrades,
  StudentWeb,
  TeacherGradebook,
  WebWindow,
} from "./mockups";
import { RoleTabs } from "./role-tabs";
import type { LandingTr } from "./text";
import s from "./landing.module.css";

// Код плеера грузится, только если ролик задан
const YoutubePlayer = dynamic(() =>
  import("@/components/ui/youtube-player").then((m) => m.YoutubePlayer),
);

type Tr = { tr: LandingTr };

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/**
 * Заголовок с одним словом в акценте: слово — ключ *.title_accent, ровно как
 * в заголовке (scripts/landing.test.ts). Нет в заголовке — без акцента.
 */
function Accented({ text, word }: { text: string; word?: string }) {
  const at = word ? text.indexOf(word) : -1;
  if (!word || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <em className={s.accentWord}>{word}</em>
      {text.slice(at + word.length)}
    </>
  );
}

function Head({
  id,
  kicker,
  title,
  accent,
  lead,
}: {
  id: string;
  kicker: string;
  title: string;
  accent?: string;
  lead?: string;
}) {
  return (
    <div className={s.head} data-reveal>
      <GlassLabel>{kicker}</GlassLabel>
      <h2 id={id}>
        <Accented text={title} word={accent} />
      </h2>
      {lead && <p>{lead}</p>}
    </div>
  );
}

/**
 * Заголовок hero по словам: у каждого слова своя задержка (--w), слова одной
 * строки встают одно за другим — строка за строкой. Слова видны с первого
 * кадра (анимация — с полупрозрачного), LCP не откладывается.
 */
function HeroTitle({ text, accent }: { text: string; accent: string }) {
  const tokens = text.split(" ");
  const marked = accent ? tokens.findIndex((t) => t.includes(accent)) : -1;
  return (
    <h1 id="hero-title">
      {tokens.map((token, i) => {
        const mark = i === marked;
        return (
          <Fragment key={i}>
            {i > 0 && " "}
            <span className={s.word} style={{ "--w": i } as CSSProperties}>
              {mark ? <Accented text={token} word={accent} /> : token}
            </span>
          </Fragment>
        );
      })}
    </h1>
  );
}

export function Hero({ tr }: Tr) {
  return (
    <section className={s.hero} aria-labelledby="hero-title">
      <div className={s.heroText}>
        <GlassLabel>{tr("landing.hero.eyebrow")}</GlassLabel>
        <HeroTitle
          text={tr("landing.hero.title")}
          accent={tr("landing.hero.title_accent")}
        />
        <p>{tr("landing.hero.lead")}</p>
        <div className={s.heroCtas}>
          <a href="#contacts" className={`${s.btn} ${s.btnPrimary}`}>
            {tr("landing.nav.contact")}
            <ArrowRight aria-hidden className="size-4" />
          </a>
          <a href="/login" className={`${s.btn} ${s.btnGlass}`}>
            {tr("landing.nav.login")}
          </a>
        </div>
      </div>
      <div className={s.heroArt} data-hero-art>
        <WebWindow
          blur
          className={s.heroWindow}
          label={tr("landing.hero.window_label")}
        >
          <StudentWeb tr={tr} />
        </WebWindow>
        <Phone app label={tr("landing.hero.mock_alt")}>
          <HomeApp tr={tr} />
        </Phone>
      </div>
      <p className={s.heroNote}>{tr("landing.hero.mock_note")}</p>
    </section>
  );
}

export function Problem({ tr }: Tr) {
  return (
    <section className={s.section} aria-labelledby="problem-title">
      <Head
        id="problem-title"
        kicker={tr("landing.problem.kicker")}
        title={tr("landing.problem.title")}
        accent={tr("landing.problem.title_accent")}
      />
      <div className={s.problem}>
        <Glass className={s.card} data-reveal>
          <GlassLabel>{tr("landing.problem.before_label")}</GlassLabel>
          <ul className={s.before}>
            {range(5).map((n) => (
              <li key={n}>
                <X aria-hidden className="size-4 shrink-0" />
                {tr(`landing.problem.before_${n}`)}
              </li>
            ))}
          </ul>
        </Glass>
        <Glass className={s.card} data-reveal>
          <GlassLabel>{tr("landing.problem.after_label")}</GlassLabel>
          <h3>{tr("landing.problem.after_title")}</h3>
          <ul className={s.links}>
            {range(3).map((n) => (
              <li key={n}>
                <span>{tr(`landing.problem.link_${n}_from`)}</span>
                <ArrowRight aria-hidden className="size-4 shrink-0" />
                <span>{tr(`landing.problem.link_${n}_to`)}</span>
              </li>
            ))}
          </ul>
        </Glass>
      </div>
    </section>
  );
}

function RolePanel({
  items,
  mock,
  alt,
}: {
  items: string[];
  mock: ReactNode;
  alt: string;
}) {
  return (
    <div className={s.rolePanel}>
      <ul className={s.roleList}>
        {items.map((item) => (
          <li key={item}>
            <Check aria-hidden className="size-4 shrink-0" />
            {item}
          </li>
        ))}
      </ul>
      <div className={s.roleMock} role="img" aria-label={alt}>
        {mock}
      </div>
    </div>
  );
}

export function Roles({ tr }: Tr) {
  const list = (role: string, n: number) =>
    range(n).map((i) => tr(`landing.roles.${role}_${i}`));
  return (
    <section id="roles" className={s.section} aria-labelledby="roles-title">
      <Head
        id="roles-title"
        kicker={tr("landing.roles.kicker")}
        title={tr("landing.roles.title")}
        accent={tr("landing.roles.title_accent")}
        lead={tr("landing.roles.lead")}
      />
      <div data-reveal>
        <RoleTabs
          label={tr("landing.roles.tabs_label")}
          className={s.roleTabs}
          tabs={[
            { id: "student", label: tr("landing.roles.student") },
            { id: "teacher", label: tr("landing.roles.teacher") },
            { id: "admin", label: tr("landing.roles.admin") },
          ]}
        >
          {[
            <RolePanel
              key="student"
              items={list("student", 12)}
              alt={tr("landing.roles.mock_student")}
              mock={
                <Phone>
                  <StudentGrades tr={tr} />
                </Phone>
              }
            />,
            <RolePanel
              key="teacher"
              items={list("teacher", 7)}
              alt={tr("landing.roles.mock_teacher")}
              mock={
                <WebWindow>
                  <TeacherGradebook tr={tr} />
                </WebWindow>
              }
            />,
            <RolePanel
              key="admin"
              items={list("admin", 8)}
              alt={tr("landing.roles.mock_admin")}
              mock={
                <WebWindow>
                  <AdminSchedule tr={tr} />
                </WebWindow>
              }
            />,
          ]}
        </RoleTabs>
      </div>
    </section>
  );
}

function Feature({
  title,
  text,
  neon = false,
  className = "",
  children,
}: {
  title: string;
  text: string;
  neon?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Glass as="article" neon={neon} className={`${s.card} ${className}`} data-reveal>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
      <div aria-hidden className={s.cardMock}>
        {children}
      </div>
    </Glass>
  );
}

export function Unique({ tr }: Tr) {
  return (
    <section id="unique" className={s.section} aria-labelledby="unique-title">
      <Head
        id="unique-title"
        kicker={tr("landing.unique.kicker")}
        title={tr("landing.unique.title")}
        accent={tr("landing.unique.title_accent")}
        lead={tr("landing.unique.lead")}
      />
      <div className={s.unique}>
        <Feature
          className={s.half}
          title={tr("landing.unique.blink_title")}
          text={tr("landing.unique.blink_text")}
        >
          <BlinkMock tr={tr} />
        </Feature>
        <Feature
          className={s.half}
          title={tr("landing.unique.ai_title")}
          text={tr("landing.unique.ai_text")}
        >
          <AiMock tr={tr} />
        </Feature>
        <Feature
          neon
          className={s.full}
          title={tr("landing.unique.qr_title")}
          text={tr("landing.unique.qr_text")}
        >
          <QrMock tr={tr} />
        </Feature>
        <Feature
          title={tr("landing.unique.hint_title")}
          text={tr("landing.unique.hint_text")}
        >
          <GradeHint tr={tr} />
        </Feature>
        <Feature
          title={tr("landing.unique.cert_title")}
          text={tr("landing.unique.cert_text")}
        >
          <CertMock tr={tr} />
        </Feature>
        <Feature
          title={tr("landing.unique.pay_title")}
          text={tr("landing.unique.pay_text")}
        >
          <PayMock tr={tr} />
        </Feature>
      </div>
    </section>
  );
}

export function Brand({ tr, lang }: Tr & { lang: LandingLang }) {
  return (
    <section id="brand" className={s.section} aria-labelledby="brand-title">
      <AccentDemo
        label={tr("landing.brand.colors_label")}
        options={ACCENT_IDS.map((id) => ({
          id,
          ...ACCENTS[id],
          label: tr(`landing.brand.color_${id}`),
        }))}
        intro={
          <>
            <Head
              id="brand-title"
              kicker={tr("landing.brand.kicker")}
              title={tr("landing.brand.title")}
        accent={tr("landing.brand.title_accent")}
              lead={tr("landing.brand.lead")}
            />
            <nav
              aria-label={tr("landing.brand.langs_label")}
              className={s.langNames}
            >
              {LANDING_LANGS.map((l) => (
                <a
                  key={l}
                  href={LANDING_HREF[l]}
                  hrefLang={l}
                  lang={l}
                  aria-current={l === lang ? "page" : undefined}
                  className="g-chip g-chip-lg"
                >
                  {LOCALE_NAMES[l]}
                </a>
              ))}
            </nav>
          </>
        }
      >
        <div role="img" aria-label={tr("landing.brand.mock_alt")}>
          <Phone app>
            <HomeApp tr={tr} />
          </Phone>
        </div>
      </AccentDemo>
    </section>
  );
}

export function Security({ tr }: Tr) {
  const items = [
    { Icon: Database, key: "db" },
    { Icon: Building2, key: "tenant" },
    { Icon: ShieldCheck, key: "mfa" },
    { Icon: Bot, key: "bots" },
    { Icon: UserPlus, key: "invite" },
    { Icon: FlaskConical, key: "tests" },
    { Icon: Smartphone, key: "pwa" },
    { Icon: MapPin, key: "kz", planned: true },
  ];
  return (
    <section
      id="security"
      className={s.section}
      aria-labelledby="security-title"
    >
      <Head
        id="security-title"
        kicker={tr("landing.security.kicker")}
        title={tr("landing.security.title")}
        accent={tr("landing.security.title_accent")}
      />
      <ul className={s.grid4}>
        {items.map(({ Icon, key, planned }) => (
          <li key={key} className={s.fact} data-reveal>
            <Icon aria-hidden className="size-5 text-(--g-accent-soft)" />
            <h3>{tr(`landing.security.${key}_title`)}</h3>
            <p>{tr(`landing.security.${key}_text`)}</p>
            {planned && (
              <StatusBadge tone="neutral">
                {tr("landing.security.planned")}
              </StatusBadge>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Start({ tr }: Tr) {
  return (
    <section id="start" className={s.section} aria-labelledby="start-title">
      <Head
        id="start-title"
        kicker={tr("landing.start.kicker")}
        title={tr("landing.start.title")}
        accent={tr("landing.start.title_accent")}
      />
      <ol className={s.grid4}>
        {range(4).map((n) => (
          <li key={n} className={s.fact} data-reveal>
            <span aria-hidden className={s.stepNum}>
              {n}
            </span>
            <h3>{tr(`landing.start.step_${n}_title`)}</h3>
            <p>{tr(`landing.start.step_${n}_text`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function contactItems(tr: LandingTr) {
  return [
    {
      Icon: Mail,
      name: tr("landing.cta.email"),
      label: CONTACTS.email,
      href: EMAIL_HREF,
    },
    ...(LANDING_SHOW_WHATSAPP
      ? [
          {
            Icon: MessageCircle,
            name: tr("landing.cta.whatsapp"),
            ...CONTACTS.whatsapp,
          },
        ]
      : []),
    { Icon: Send, name: tr("landing.cta.telegram"), ...CONTACTS.telegram },
    ...(LANDING_INSTAGRAM_URL
      ? [
          {
            Icon: AtSign,
            name: tr("landing.cta.instagram"),
            label: LANDING_INSTAGRAM_URL.replace(
              /^https?:\/\/(www\.)?instagram\.com\//,
              "",
            ).replace(/\/$/, ""),
            href: LANDING_INSTAGRAM_URL,
          },
        ]
      : []),
  ];
}

const external = (href: string) =>
  href.startsWith("mailto:")
    ? {}
    : { target: "_blank", rel: "noopener noreferrer" };

export function Founder({ tr }: Tr) {
  return (
    <section id="founder" className={s.section} aria-labelledby="founder-title">
      <Glass className={s.founder} data-reveal>
        <Image
          src="/founder.jpg"
          alt={tr("landing.founder.name")}
          width={960}
          height={1161}
          sizes="(min-width: 1024px) 300px, (min-width: 640px) 240px, 100vw"
          className={s.founderPhoto}
        />
        <div className={s.founderBody}>
          <GlassLabel>
            <span id="founder-title">{tr("landing.founder.kicker")}</span>
          </GlassLabel>
          <h2>{tr("landing.founder.name")}</h2>
          <p className={s.founderRole}>{tr("landing.founder.role")}</p>
          <p className={s.founderStudy}>{tr("landing.founder.study")}</p>
          <p className={s.founderText}>{tr("landing.founder.text")}</p>
          <p className={s.founderStudy}>{tr("landing.founder.certificate")}</p>
          <ul
            className={s.founderLinks}
            aria-label={tr("landing.cta.list_label")}
          >
            {contactItems(tr).map(({ Icon, name, href }) => (
              <li key={name}>
                <a href={href} aria-label={name} {...external(href)}>
                  <Icon aria-hidden className="size-[18px]" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </Glass>
    </section>
  );
}

/** Ссылка задаётся одной константой LANDING_VIDEO_URL, без неё блока нет. */
export function Video({ tr }: Tr) {
  const id = LANDING_VIDEO_URL ? youtubeId(LANDING_VIDEO_URL) : null;
  if (!id) return null;
  const title = tr("landing.video.title");
  return (
    <section id="video" className={s.section} aria-labelledby="video-title">
      <Head
        id="video-title"
        kicker={tr("landing.video.kicker")}
        title={title}
      />
      <Glass className={s.video} data-reveal>
        <YoutubePlayer youtubeId={id} title={title} label={title} />
      </Glass>
    </section>
  );
}

export function Faq({ tr }: Tr) {
  return (
    <section id="faq" className={s.section} aria-labelledby="faq-title">
      <Head
        id="faq-title"
        kicker={tr("landing.faq.kicker")}
        title={tr("landing.faq.title")}
        accent={tr("landing.faq.title_accent")}
      />
      <Glass className={s.faq} data-reveal>
        {range(6).map((n) => (
          <details key={n}>
            <summary>
              {tr(`landing.faq.q${n}`)}
              <ChevronDown aria-hidden className="size-5 shrink-0" />
            </summary>
            <p>{tr(`landing.faq.a${n}`)}</p>
          </details>
        ))}
      </Glass>
    </section>
  );
}

export function Cta({ tr }: Tr) {
  return (
    <section id="contacts" className={s.section} aria-labelledby="contacts-title">
      <Glass className={s.cta} data-reveal>
        <Head
          id="contacts-title"
          kicker={tr("landing.cta.kicker")}
          title={tr("landing.cta.title")}
        accent={tr("landing.cta.title_accent")}
          lead={tr("landing.cta.text")}
        />
        <ul className={s.contacts} aria-label={tr("landing.cta.list_label")}>
          {contactItems(tr).map(({ Icon, name, label, href }) => (
            <li key={name}>
              <a href={href} {...external(href)}>
                <Icon aria-hidden className="size-5 shrink-0" />
                <span className="min-w-0">
                  <span>{name}</span>
                  <b>{label}</b>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </Glass>
    </section>
  );
}
