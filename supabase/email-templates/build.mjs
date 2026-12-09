/**
 * Шаблоны писем Supabase Auth в стиле Blvck.App:
 *   node supabase/email-templates/build.mjs
 * пишет рядом *.html (вставлять в Supabase → Authentication → Email Templates)
 * и preview.html (все письма на одной странице, с примерными значениями).
 *
 * Ссылки — на /auth/confirm?token_hash={{ .TokenHash }}&type=… (verifyOtp на
 * сервере, app/auth/confirm/route.ts): работают на любом устройстве.
 *
 * Почтовики: табличная вёрстка, стили инлайн (в <style> — только адаптив и
 * подсказки тёмного режима), ширина 600px, без картинок, шрифтов, JS и
 * трекинга. Без HTML-комментариев (и условных для Outlook): Supabase
 * разбирает шаблон Go html/template, а он комментарии вырезает — поэтому
 * кнопка — ячейка таблицы с bgcolor, она держится и в Outlook.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));

/** Цвета приложения (tailwind blk-*, акцент по умолчанию). */
const C = {
  bg: "#0a0a0c",
  card: "#131316",
  border: "#26262c",
  inner: "#17171b",
  text: "#f3f3f5",
  body: "#c9c9cf",
  muted: "#8a8a93",
  faint: "#5c5c66",
  silver: "#e4e4e8",
  /* Розовый бренда — BRAND в lib/data/institution.ts */
  accent: "#f47fc4",
  onAccent: "#1a1014",
};
const FONT = "Poppins, Arial, Helvetica, sans-serif";
const SITE = "https://blvckapp.com";

/** Срок ссылок — Supabase → Authentication → Email → «Email OTP Expiration» (по умолчанию 3600 с). */
const EXPIRES = "1 час";

const confirmUrl = (type) =>
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=${type}`;

/**
 * Язык письма — .Data.locale (метаданные аккаунта): у приглашения — язык
 * учреждения (lib/supabase/invite.ts), дальше — выбор пользователя
 * (lib/i18n/client.ts). printf: у старых аккаунтов ключа нет, а eq с nil —
 * ошибка шаблона. Нет ключа — русский.
 */
const LANG = `printf "%v" .Data.locale`;
const byLocale = (ru, kk, en) =>
  `{{ if eq (${LANG}) "kk" }}${kk}{{ else if eq (${LANG}) "en" }}${en}{{ else }}${ru}{{ end }}`;

/** Постоянные строки шаблона. */
const COMMON = {
  ru: {
    expires: `Ссылка одноразовая и действует ${EXPIRES}.`,
    copy: "Кнопка не нажимается? Скопируйте ссылку в браузер:",
    about: "Blvck.App — платформа для колледжей и вузов",
    auto: "Письмо отправлено автоматически, не отвечайте на него.",
  },
  kk: {
    expires: "Сілтеме бір реттік және 1 сағат жарамды.",
    copy: "Батырма басылмай ма? Сілтемені браузерге көшіріңіз:",
    about:
      "Blvck.App — колледждер мен жоғары оқу орындарына арналған платформа",
    auto: "Хат автоматты түрде жіберілді, оған жауап бермеңіз.",
  },
  en: {
    expires: "The link works once and is valid for 1 hour.",
    copy: "Button not working? Copy the link into your browser:",
    about: "Blvck.App is a platform for colleges and universities",
    auto: "This email was sent automatically, please do not reply.",
  },
};

/** Переводы писем: ключ — file. */
const TRANSLATIONS = {
  "invite.html": {
    kk: {
      subject: "Blvck.App-қа шақыру",
      preheader: "Сізге аккаунт жасалды — құпиясөз орнатып, кіріңіз.",
      title: "Сізді Blvck.App-қа шақырды",
      text: [
        "Оқу орныңыздың әкімшісі сізге аккаунт жасады. Құпиясөз орнатып, кабинетке кіру үшін батырманы басыңыз.",
      ],
      button: "Шақыруды қабылдау",
      ignore: "Шақыруды күтпеген болсаңыз, хатты елемеңіз.",
    },
    en: {
      subject: "Invitation to Blvck.App",
      preheader: "An account was created for you — set a password and sign in.",
      title: "You are invited to Blvck.App",
      text: [
        "An administrator at your institution created an account for you. Press the button to set a password and sign in.",
      ],
      button: "Accept invitation",
      ignore:
        "If you were not expecting this invitation, just ignore this email.",
    },
  },
  "reset-password.html": {
    kk: {
      subject: "Blvck.App құпиясөзін қалпына келтіру",
      preheader: "Жаңа құпиясөз орнатуға арналған сілтеме.",
      title: "Құпиясөзді қалпына келтіру",
      text: [
        "{{ .Email }} үшін құпиясөзді ауыстыру сұрауын алдық. Жаңасын орнату үшін батырманы басыңыз — оған дейін бұрынғысы жарамды.",
      ],
      button: "Жаңа құпиясөз орнату",
      ignore: "Сұрамаған болсаңыз, хатты елемеңіз.",
    },
    en: {
      subject: "Reset your Blvck.App password",
      preheader: "A link to set a new password.",
      title: "Password reset",
      text: [
        "We received a request to change the password for {{ .Email }}. Press the button to set a new one — the current password works until then.",
      ],
      button: "Set a new password",
      ignore: "If you did not request this, just ignore this email.",
    },
  },
  "confirm-signup.html": {
    kk: {
      subject: "Blvck.App-та email-ды растаңыз",
      preheader: "Тіркеуді аяқтау үшін мекенжайды растаңыз.",
      title: "Email-ды растаңыз",
      text: [
        "Бір қадам қалды: {{ .Email }} сіздің мекенжайыңыз екенін растаңыз, сонда Blvck.App аккаунты дайын болады.",
      ],
      button: "Email-ды растау",
      ignore: "Сұрамаған болсаңыз, хатты елемеңіз.",
    },
    en: {
      subject: "Confirm your email in Blvck.App",
      preheader: "Confirm your address to finish signing up.",
      title: "Confirm your email",
      text: [
        "One step left: confirm that {{ .Email }} is your address and your Blvck.App account will be ready.",
      ],
      button: "Confirm email",
      ignore: "If you did not request this, just ignore this email.",
    },
  },
  "magic-link.html": {
    kk: {
      subject: "Blvck.App-қа кіру",
      preheader: "Құпиясөзсіз кіруге арналған бір реттік сілтеме.",
      title: "Кіру сілтемесі",
      text: [
        "Blvck.App-қа {{ .Email }} ретінде кіру үшін батырманы басыңыз — құпиясөз керек емес.",
      ],
      button: "Blvck.App-қа кіру",
      ignore: "Сұрамаған болсаңыз, хатты елемеңіз.",
    },
    en: {
      subject: "Sign in to Blvck.App",
      preheader: "A one-time link to sign in without a password.",
      title: "Sign-in link",
      text: [
        "Press the button to sign in to Blvck.App as {{ .Email }} — no password needed.",
      ],
      button: "Sign in to Blvck.App",
      ignore: "If you did not request this, just ignore this email.",
    },
  },
  "change-email.html": {
    kk: {
      subject: "Blvck.App-та жаңа email-ды растаңыз",
      preheader: "Аккаунт мекенжайын ауыстыруды растаңыз.",
      title: "Email ауыстыру",
      text: [
        "Сіз Blvck.App аккаунтының мекенжайын {{ .Email }} орнына {{ .NewEmail }} етіп ауыстырып жатырсыз. Өзгерісті төмендегі батырмамен растаңыз.",
      ],
      button: "Ауыстыруды растау",
      ignore:
        "Email-ды ауыстырмаған болсаңыз, хатты елеп, құпиясөзді ауыстырыңыз.",
    },
    en: {
      subject: "Confirm your new email in Blvck.App",
      preheader: "Confirm the change of your account address.",
      title: "Email change",
      text: [
        "You are changing your Blvck.App account address from {{ .Email }} to {{ .NewEmail }}. Confirm the change with the button below.",
      ],
      button: "Confirm change",
      ignore:
        "If you did not change your email, ignore this message and change your password.",
    },
  },
};

/** Письма: файл, subject, тип ссылки, тексты. */
const EMAILS = [
  {
    file: "invite.html",
    name: "Invite user",
    subject: "Приглашение в Blvck.App",
    type: "invite",
    preheader: "Для вас создан аккаунт — задайте пароль и войдите.",
    title: "Вас пригласили в Blvck.App",
    text: [
      "Администратор вашего учебного заведения создал для вас аккаунт. Нажмите кнопку, чтобы задать пароль и войти в свой кабинет.",
    ],
    button: "Принять приглашение",
    ignore: "Если вы не ждали приглашения — просто проигнорируйте письмо.",
  },
  {
    file: "reset-password.html",
    name: "Reset Password",
    subject: "Сброс пароля в Blvck.App",
    type: "recovery",
    preheader: "Ссылка, чтобы задать новый пароль.",
    title: "Сброс пароля",
    text: [
      "Мы получили запрос на смену пароля для {{ .Email }}. Нажмите кнопку, чтобы задать новый — до этого действует прежний.",
    ],
    button: "Задать новый пароль",
    ignore: "Если вы не запрашивали — просто проигнорируйте письмо.",
  },
  {
    file: "confirm-signup.html",
    name: "Confirm signup",
    subject: "Подтвердите email в Blvck.App",
    // Тип для token_hash подтверждения регистрации — email (signup устарел)
    type: "email",
    preheader: "Подтвердите адрес, чтобы завершить регистрацию.",
    title: "Подтвердите email",
    text: [
      "Остался один шаг: подтвердите, что {{ .Email }} — ваш адрес, и аккаунт Blvck.App будет готов.",
    ],
    button: "Подтвердить email",
    ignore: "Если вы не запрашивали — просто проигнорируйте письмо.",
  },
  {
    file: "magic-link.html",
    name: "Magic Link",
    subject: "Вход в Blvck.App",
    type: "magiclink",
    preheader: "Одноразовая ссылка для входа без пароля.",
    title: "Ссылка для входа",
    text: [
      "Нажмите кнопку, чтобы войти в Blvck.App как {{ .Email }} — пароль не понадобится.",
    ],
    button: "Войти в Blvck.App",
    ignore: "Если вы не запрашивали — просто проигнорируйте письмо.",
  },
  {
    file: "change-email.html",
    name: "Change Email Address",
    subject: "Подтвердите новый email в Blvck.App",
    type: "email_change",
    preheader: "Подтвердите смену адреса аккаунта.",
    title: "Смена email",
    text: [
      "Вы меняете адрес аккаунта Blvck.App с {{ .Email }} на {{ .NewEmail }}. Подтвердите изменение кнопкой ниже.",
    ],
    button: "Подтвердить смену",
    ignore: "Если вы не меняли email — проигнорируйте письмо и смените пароль.",
  },
];

/**
 * «Blvck.App»: Blvck — серебристый, точка и App — розовые. Точка круглая
 * (как у логотипа в приложении), не символом шрифта; Outlook без
 * border-radius нарисует её квадратной — тоже читается.
 */
const LOGO = `<span style="font-family:${FONT};font-size:26px;font-weight:700;letter-spacing:-0.5px;line-height:32px;color:${C.silver};">Blvck</span><span style="display:inline-block;width:6px;height:6px;margin:0 2px 0 3px;border-radius:50%;background-color:${C.accent};font-size:1px;line-height:6px;vertical-align:baseline;">&nbsp;</span><span style="font-family:${FONT};font-size:26px;font-weight:700;letter-spacing:-0.5px;line-height:32px;color:${C.accent};">App</span>`;

/** Bulletproof-кнопка: ячейка с bgcolor (Outlook) + ссылка с отступами. */
function button(href, label) {
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
                    <tr>
                      <td align="center" bgcolor="${C.accent}" style="border-radius:12px;background-color:${C.accent};">
                        <a href="${href}" target="_blank" class="blk-button" style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:16px;font-weight:600;line-height:20px;color:${C.onAccent};text-decoration:none;border-radius:12px;border:1px solid ${C.accent};">${label}</a>
                      </td>
                    </tr>
                  </table>`;
}

const p = (text, style) =>
  `<p style="margin:0;font-family:${FONT};${style}">${text}</p>`;

function renderIn(lang, email) {
  const t = COMMON[lang];
  const href = confirmUrl(email.type);
  const paragraphs = email.text
    .map((t) =>
      p(
        t,
        `padding:0 0 14px 0;font-size:16px;line-height:24px;color:${C.body};`,
      ),
    )
    .join("\n                  ");

  return `<!DOCTYPE html>
<html lang="${lang}" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${email.subject}</title>
<style>
  :root { color-scheme: dark light; supported-color-schemes: dark light; }
  body { margin: 0 !important; padding: 0 !important; width: 100% !important; }
  a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
  @media (prefers-color-scheme: dark) {
    .blk-bg { background-color: ${C.bg} !important; }
    .blk-card { background-color: ${C.card} !important; }
    .blk-button { color: ${C.onAccent} !important; }
  }
  @media only screen and (max-width: 620px) {
    .blk-outer { padding: 24px 12px !important; }
    .blk-pad { padding-left: 24px !important; padding-right: 24px !important; }
    .blk-title { font-size: 22px !important; line-height: 30px !important; }
  }
</style>
</head>
<body class="blk-bg" style="margin:0;padding:0;width:100%;background-color:${C.bg};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${C.bg};">${email.preheader}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" class="blk-bg" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${C.bg}" style="width:100%;background-color:${C.bg};">
  <tr>
    <td align="center" class="blk-outer" style="padding:40px 16px;">
      <table role="presentation" width="600" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
        <tr>
          <td align="center" style="padding:0 0 24px 0;">${LOGO}</td>
        </tr>
        <tr>
          <td class="blk-card" bgcolor="${C.card}" style="background-color:${C.card};border:1px solid ${C.border};border-radius:20px;">
            <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">
              <tr>
                <td class="blk-pad" style="padding:40px 40px 32px 40px;">
                  <h1 class="blk-title" style="margin:0;padding:0 0 16px 0;font-family:${FONT};font-size:24px;line-height:32px;font-weight:600;color:${C.text};">${email.title}</h1>
                  ${paragraphs}
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:10px 0 24px 0;">
                    <tr>
                      <td>
                  ${button(href, email.button)}
                      </td>
                    </tr>
                  </table>
                  ${p(t.expires, `padding:0 0 20px 0;font-size:14px;line-height:22px;color:${C.muted};`)}
                  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">
                    <tr>
                      <td bgcolor="${C.inner}" style="padding:14px 16px;background-color:${C.inner};border:1px solid ${C.border};border-radius:12px;">
                        ${p(t.copy, `padding:0 0 6px 0;font-size:13px;line-height:20px;color:${C.muted};`)}
                        ${p(`<a href="${href}" target="_blank" style="color:${C.accent};text-decoration:underline;word-break:break-all;">${href}</a>`, `font-size:13px;line-height:20px;word-break:break-all;color:${C.accent};`)}
                      </td>
                    </tr>
                  </table>
                  ${p(email.ignore, `padding:20px 0 0 0;font-size:14px;line-height:22px;color:${C.muted};`)}
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:28px 24px 0 24px;">
            ${p(t.about, `padding:0 0 6px 0;font-size:13px;line-height:20px;color:${C.muted};`)}
            ${p(`<a href="${SITE}" target="_blank" style="color:${C.accent};text-decoration:none;">blvckapp.com</a>`, `padding:0 0 12px 0;font-size:13px;line-height:20px;`)}
            ${p(t.auto, `font-size:12px;line-height:18px;color:${C.faint};`)}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
`;
}

/** Примерные значения переменных Supabase — только для предпросмотра. */
const SAMPLE = {
  SiteURL: SITE,
  TokenHash: "pkce_3f9a1c7e5b2d4a6f8e0c1b3d5f7a9c2e4b6d8f0a1c3e5",
  Email: "a.nurlanova@example.com",
  NewEmail: "aigerim.nurlanova@example.com",
};
const fill = (html) =>
  html.replace(/\{\{ \.(\w+) \}\}/g, (m, key) => SAMPLE[key] ?? m);
const attr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

function preview(rendered) {
  const items = rendered
    .map(
      ({ email, html }) => `
  <section>
    <header>
      <h2>${email.name}</h2>
      <p><b>Subject:</b> ${email.subject} · <b>Файл:</b> <code>${email.file}</code> · <b>type:</b> <code>${email.type}</code></p>
    </header>
    <div class="frames">
      <figure><figcaption>Десктоп · 640px</figcaption><iframe title="${email.name} — десктоп" width="640" height="760" srcdoc="${attr(fill(html))}"></iframe></figure>
      <figure><figcaption>Телефон · 375px</figcaption><iframe title="${email.name} — телефон" width="375" height="760" srcdoc="${attr(fill(html))}"></iframe></figure>
    </div>
  </section>`,
    )
    .join("\n");
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Письма Blvck.App</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 32px 16px; background: #050506; color: #f3f3f5; font-family: Arial, Helvetica, sans-serif; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  .lead { margin: 0 0 32px; color: #8a8a93; font-size: 14px; }
  section { margin: 0 0 48px; }
  h2 { margin: 0 0 4px; font-size: 18px; }
  header p { margin: 0 0 12px; color: #8a8a93; font-size: 13px; }
  code { color: ${C.accent}; }
  .frames { display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start; }
  figure { margin: 0; }
  figcaption { margin: 0 0 6px; color: #5c5c66; font-size: 12px; }
  iframe { display: block; max-width: calc(100vw - 32px); border: 1px solid #222226; border-radius: 12px; background: #0a0a0c; }
</style>
</head>
<body>
<h1>Письма Supabase Auth — Blvck.App</h1>
<p class="lead">Предпросмотр с примерными значениями ({{ .SiteURL }} = ${SITE}). В Supabase вставлять файлы из supabase/email-templates/, не этот.</p>
${items}
</body>
</html>
`;
}

const version = (email, lang) =>
  lang === "ru" ? email : { ...email, ...TRANSLATIONS[email.file][lang] };

/** Письмо на три языка: выбирает Supabase по .Data.locale. */
const render = (email) =>
  byLocale(
    renderIn("ru", email),
    renderIn("kk", version(email, "kk")),
    renderIn("en", version(email, "en")),
  );

/** Subject для вставки в Supabase: тот же выбор языка. */
const subjectOf = (email) =>
  byLocale(
    email.subject,
    version(email, "kk").subject,
    version(email, "en").subject,
  );

const rendered = EMAILS.flatMap((email) =>
  ["ru", "kk", "en"].map((lang) => ({
    email: version(email, lang),
    html: renderIn(lang, version(email, lang)),
  })),
);
for (const email of EMAILS) writeFileSync(join(DIR, email.file), render(email));
writeFileSync(
  join(DIR, "subjects.txt"),
  EMAILS.map((e) => `${e.name}\n${subjectOf(e)}\n`).join("\n"),
);
writeFileSync(join(DIR, "preview.html"), preview(rendered));
console.log(
  `Шаблоны: ${EMAILS.map((e) => e.file).join(", ")} + subjects.txt, preview.html`,
);
