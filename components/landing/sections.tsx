import {
  ArrowRight,
  ArrowUpRight,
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
import { GlassLabel } from "@/components/glass/glass";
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
/** Раздел страницы: num — его номер «01», «02»… (считает landing.tsx) */
type Section = Tr & { num: string };

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Номер ячейки сетки: «01» */
const pad = (n: number) => String(n).padStart(2, "0");

/** Каскад появления ячеек: задержка — по номеру (--i) */
const cascade = (i: number) => ({ "--i": i }) as CSSProperties;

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

/**
 * Строка над разделом: «01 / НАЗВАНИЕ» слева, короткая подпись справа, снизу
 * линия. Название — kicker раздела, капс — стилем.
 */
function SectionHead({
  num,
  label,
  note,
}: {
  num?: string;
  label: ReactNode;
  note?: string;
}) {
  return (
    <div className={`${s.secHead} ${s.mono}`} data-reveal>
      <span>
        {num && (
          <>
            <b>{num}</b> /{" "}
          </>
        )}
        {label}
      </span>
      {note && <span className={s.secNote}>{note}</span>}
    </div>
  );
}

function Head({
  id,
  title,
  accent,
  lead,
}: {
  id: string;
  title: string;
  accent?: string;
  lead?: string;
}) {
  return (
    <div className={s.head} data-reveal>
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
      {tokens.map((token, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          <span className={s.word} style={{ "--w": i } as CSSProperties}>
            {i === marked ? <Accented text={token} word={accent} /> : token}
          </span>
        </Fragment>
      ))}
    </h1>
  );
}

export function Hero({ tr }: Tr) {
  return (
    <section className={s.hero} aria-labelledby="hero-title" data-section="">
      <SectionHead
        label={tr("landing.hero.eyebrow")}
        note={tr("landing.frame.note_hero")}
      />
      <div className={s.heroText}>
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
      <p className={`${s.heroNote} ${s.mono}`}>
        {tr("landing.hero.mock_note")}
      </p>
    </section>
  );
}

export function Problem({ tr, num }: Section) {
  return (
    <section
      id="problem"
      className={s.section}
      aria-labelledby="problem-title"
      data-section="problem"
    >
      <SectionHead
        num={num}
        label={tr("landing.problem.kicker")}
        note={tr("landing.frame.note_problem")}
      />
      <Head
        id="problem-title"
        title={tr("landing.problem.title")}
        accent={tr("landing.problem.title_accent")}
      />
      <div className={`${s.cells} ${s.cols2}`}>
        <div className={s.cell} data-reveal style={cascade(0)}>
          <GlassLabel>{tr("landing.problem.before_label")}</GlassLabel>
          <ul className={s.before}>
            {range(5).map((n) => (
              <li key={n}>
                <X aria-hidden className="size-4 shrink-0" />
                {tr(`landing.problem.before_${n}`)}
              </li>
            ))}
          </ul>
        </div>
        <div className={s.cell} data-reveal style={cascade(1)}>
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
        </div>
      </div>
    </section>
  );
}

/**
 * Макет роли как снимок: подпись капсом под ним, при наведении — «Открыть ↗»
 * (вход в кабинет). На сенсорных экранах кнопка видна всегда.
 */
function RolePanel({
  items,
  mock,
  alt,
  caption,
  open,
}: {
  items: string[];
  mock: ReactNode;
  alt: string;
  caption: string;
  open: string;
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
      <figure className={s.shot}>
        <div className={s.roleMock} role="img" aria-label={alt}>
          {mock}
        </div>
        <figcaption className={`${s.shotCaption} ${s.mono}`}>
          <span>{caption}</span>
          <a
            href="/login"
            className={`${s.shotOpen} ${s.mono}`}
            aria-label={`${open}: ${caption}`}
          >
            {open}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
        </figcaption>
      </figure>
    </div>
  );
}

export function Roles({ tr, num }: Section) {
  const list = (role: string, n: number) =>
    range(n).map((i) => tr(`landing.roles.${role}_${i}`));
  const open = tr("landing.frame.open");
  return (
    <section
      id="roles"
      className={s.section}
      aria-labelledby="roles-title"
      data-section="roles"
    >
      <SectionHead
        num={num}
        label={tr("landing.roles.kicker")}
        note={tr("landing.frame.note_roles")}
      />
      <Head
        id="roles-title"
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
              caption={tr("landing.roles.student")}
              open={open}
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
              caption={tr("landing.roles.teacher")}
              open={open}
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
              caption={tr("landing.roles.admin")}
              open={open}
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

/** Ячейка сетки: номер в правом верхнем углу, заголовок, текст, макет. */
function Feature({
  n,
  title,
  text,
  children,
}: {
  n: number;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <article className={s.cell} data-reveal style={cascade(n - 1)}>
      <span aria-hidden className={`${s.cellNum} ${s.mono}`}>
        {pad(n)}
      </span>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
      <div aria-hidden className={s.cardMock}>
        {children}
      </div>
    </article>
  );
}

export function Unique({ tr, num }: Section) {
  const features: [string, ReactNode][] = [
    ["blink", <BlinkMock key="blink" tr={tr} />],
    ["ai", <AiMock key="ai" tr={tr} />],
    ["qr", <QrMock key="qr" tr={tr} />],
    ["hint", <GradeHint key="hint" tr={tr} />],
    ["cert", <CertMock key="cert" tr={tr} />],
    ["pay", <PayMock key="pay" tr={tr} />],
  ];
  return (
    <section
      id="unique"
      className={s.section}
      aria-labelledby="unique-title"
      data-section="unique"
    >
      <SectionHead
        num={num}
        label={tr("landing.unique.kicker")}
        note={tr("landing.frame.note_unique")}
      />
      <Head
        id="unique-title"
        title={tr("landing.unique.title")}
        accent={tr("landing.unique.title_accent")}
        lead={tr("landing.unique.lead")}
      />
      <div className={`${s.cells} ${s.cols3}`}>
        {features.map(([key, mock], i) => (
          <Feature
            key={key}
            n={i + 1}
            title={tr(`landing.unique.${key}_title`)}
            text={tr(`landing.unique.${key}_text`)}
          >
            {mock}
          </Feature>
        ))}
      </div>
    </section>
  );
}

export function Brand({ tr, num, lang }: Section & { lang: LandingLang }) {
  return (
    <section
      id="brand"
      className={s.section}
      aria-labelledby="brand-title"
      data-section="brand"
    >
      <SectionHead
        num={num}
        label={tr("landing.brand.kicker")}
        note={tr("landing.frame.note_brand")}
      />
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

export function Security({ tr, num }: Section) {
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
      data-section="security"
    >
      <SectionHead
        num={num}
        label={tr("landing.security.kicker")}
        note={tr("landing.frame.note_security")}
      />
      <Head
        id="security-title"
        title={tr("landing.security.title")}
        accent={tr("landing.security.title_accent")}
      />
      <ul className={`${s.cells} ${s.cols4}`}>
        {items.map(({ Icon, key, planned }, i) => (
          <li key={key} className={s.cell} data-reveal style={cascade(i)}>
            <span aria-hidden className={`${s.cellNum} ${s.mono}`}>
              {pad(i + 1)}
            </span>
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

export function Start({ tr, num }: Section) {
  return (
    <section
      id="start"
      className={s.section}
      aria-labelledby="start-title"
      data-section="start"
    >
      <SectionHead
        num={num}
        label={tr("landing.start.kicker")}
        note={`${tr("landing.start.step_1_title")} → ${tr("landing.start.step_4_title")}`}
      />
      <Head
        id="start-title"
        title={tr("landing.start.title")}
        accent={tr("landing.start.title_accent")}
      />
      <ol className={`${s.cells} ${s.cols4}`}>
        {range(4).map((n) => (
          <li key={n} className={s.cell} data-reveal style={cascade(n - 1)}>
            <span aria-hidden className={s.stepNum}>
              {pad(n)}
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

export function Founder({ tr, num }: Section) {
  return (
    <section
      id="founder"
      className={s.section}
      aria-labelledby="founder-title"
      data-section="founder"
    >
      <SectionHead num={num} label={tr("landing.founder.kicker")} />
      <div className={s.founder} data-reveal>
        <Image
          src="/founder-v2.jpg"
          alt={tr("landing.founder.photo_alt")}
          width={800}
          height={1063}
          sizes="(min-width: 1024px) 300px, (min-width: 640px) 240px, 100vw"
          className={s.founderPhoto}
        />
        <div className={s.founderBody}>
          <h2 id="founder-title">{tr("landing.founder.name")}</h2>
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
      </div>
    </section>
  );
}

/** Ролик задан одной константой LANDING_VIDEO_URL: без неё раздела нет. */
export const hasVideo = () =>
  !!(LANDING_VIDEO_URL && youtubeId(LANDING_VIDEO_URL));

export function Video({ tr, num }: Section) {
  const id = LANDING_VIDEO_URL ? youtubeId(LANDING_VIDEO_URL) : null;
  if (!id) return null;
  const title = tr("landing.video.title");
  return (
    <section
      id="video"
      className={s.section}
      aria-labelledby="video-title"
      data-section="video"
    >
      <SectionHead num={num} label={tr("landing.video.kicker")} />
      <Head id="video-title" title={title} />
      <div className={s.video} data-reveal>
        <YoutubePlayer youtubeId={id} title={title} label={title} />
      </div>
    </section>
  );
}

export function Faq({ tr, num }: Section) {
  return (
    <section
      id="faq"
      className={s.section}
      aria-labelledby="faq-title"
      data-section="faq"
    >
      <SectionHead
        num={num}
        label={tr("landing.faq.kicker")}
        note={tr("landing.frame.note_faq")}
      />
      <Head
        id="faq-title"
        title={tr("landing.faq.title")}
        accent={tr("landing.faq.title_accent")}
      />
      <div className={s.faq} data-reveal>
        {range(6).map((n) => (
          <details key={n}>
            <summary>
              <span aria-hidden className={`${s.faqNum} ${s.mono}`}>
                {pad(n)}
              </span>
              <span className={s.faqQ}>{tr(`landing.faq.q${n}`)}</span>
              <ChevronDown aria-hidden className="size-5 shrink-0" />
            </summary>
            <p>{tr(`landing.faq.a${n}`)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function Cta({ tr, num }: Section) {
  const contacts = contactItems(tr);
  return (
    <section
      id="contacts"
      className={s.section}
      aria-labelledby="contacts-title"
      data-section="contacts"
    >
      <SectionHead
        num={num}
        label={tr("landing.cta.kicker")}
        note={contacts.map((c) => c.name).join(" · ")}
      />
      <Head
        id="contacts-title"
        title={tr("landing.cta.title")}
        accent={tr("landing.cta.title_accent")}
        lead={tr("landing.cta.text")}
      />
      <ul
        className={`${s.cells} ${s.contacts}`}
        aria-label={tr("landing.cta.list_label")}
      >
        {contacts.map(({ Icon, name, label, href }, i) => (
          <li key={name} className={s.cell} data-reveal style={cascade(i)}>
            <a href={href} {...external(href)}>
              <Icon aria-hidden className="size-5 shrink-0" />
              <span className="min-w-0">
                <span className={s.mono}>{name}</span>
                <b>{label}</b>
              </span>
              <ArrowUpRight aria-hidden className="ml-auto size-4 shrink-0" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
