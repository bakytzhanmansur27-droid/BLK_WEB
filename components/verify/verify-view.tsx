import { Clock, SearchX, ShieldCheck, ShieldX } from "lucide-react";
import Link from "next/link";
import type { VerifyResult } from "@/lib/certificates/verify";
import s from "./verify.module.css";

/** «2026-10-30» → «30.10.2026» */
const ruDate = (iso: string) => iso.split("-").reverse().join(".");

function Wordmark() {
  return (
    <Link href="/" aria-label="Blvck.App" className={s.wordmark}>
      <span aria-hidden className={s.metal}>
        Blvck
      </span>
      <span aria-hidden className={s.dot} />
      <span aria-hidden className={`${s.metal} ${s.metalRose}`}>
        App
      </span>
    </Link>
  );
}

function Result({ result }: { result: VerifyResult }) {
  if (result.status === "valid" || result.status === "revoked") {
    const valid = result.status === "valid";
    const Icon = valid ? ShieldCheck : ShieldX;
    return (
      <section
        aria-label="Результат проверки"
        className={`${s.card} ${valid ? s.valid : s.revoked}`}
      >
        <div className={s.status}>
          <span className={s.statusIcon}>
            <Icon size={24} strokeWidth={1.75} aria-hidden />
          </span>
          <div>
            <p className={s.statusTitle}>
              {valid ? "Действительна" : "Аннулирована"}
            </p>
            <p className={s.statusText}>
              {valid
                ? "Справка выдана учебным заведением и не отозвана."
                : "Справка отозвана учебным заведением и недействительна."}
            </p>
          </div>
        </div>
        <dl className={s.fields}>
          <div className={s.wide}>
            <dt>Учреждение</dt>
            <dd>{result.institution}</dd>
          </div>
          <div>
            <dt>Номер</dt>
            <dd>№ {result.number}</dd>
          </div>
          <div>
            <dt>Дата выдачи</dt>
            <dd>{ruDate(result.issuedAt)}</dd>
          </div>
          <div className={s.wide}>
            <dt>Студент</dt>
            <dd>{result.name}</dd>
          </div>
        </dl>
      </section>
    );
  }
  const limited = result.status === "rate_limited";
  const Icon = limited ? Clock : SearchX;
  return (
    <section
      aria-label="Результат проверки"
      className={`${s.card} ${limited ? s.limited : s.missing}`}
    >
      <div className={s.status} style={{ borderBottom: 0 }}>
        <span className={s.statusIcon}>
          <Icon size={24} strokeWidth={1.75} aria-hidden />
        </span>
        <div>
          <p className={s.statusTitle}>
            {result.status === "not_found"
              ? "Справка не найдена"
              : limited
                ? "Слишком много проверок"
                : "Проверка временно недоступна"}
          </p>
          <p className={s.statusText}>
            {result.status === "not_found"
              ? "Проверьте код: он напечатан под QR-кодом справки — 20 латинских букв и цифр."
              : limited
                ? "Подождите минуту и откройте страницу снова."
                : "Попробуйте позже."}
          </p>
        </div>
      </div>
    </section>
  );
}

/**
 * Публичная проверка подлинности справки: без входа, только учреждение,
 * номер, дата, ФИО с маской и статус. result = null — код ещё не введён.
 */
export function VerifyView({
  result,
  code,
  fontClass,
}: {
  result: VerifyResult | null;
  code: string;
  fontClass: string;
}) {
  return (
    <div className={`${s.root} ${fontClass}`}>
      <header className={s.header}>
        <Wordmark />
        <span className={s.kicker}>Проверка документов</span>
      </header>
      <main className={s.main}>
        <h1 className={s.h1}>Проверка подлинности справки</h1>
        <p className={s.lead}>
          Справки из Blvck.App содержат QR-код и код проверки. Здесь видно,
          выдана ли справка учебным заведением и действует ли она.
        </p>

        {result && <Result result={result} />}

        <form action="/verify" method="get" className={s.form}>
          <label htmlFor="verify-code" className={s.label}>
            {result ? "Проверить другую справку" : "Код проверки со справки"}
          </label>
          <input
            id="verify-code"
            name="code"
            defaultValue={result ? "" : code}
            required
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={40}
            placeholder="Например, 7K3QXW9M2PZR4TB8HC6D"
            className={s.input}
          />
          <button type="submit" className={s.button}>
            Проверить
          </button>
        </form>

        <p className={s.note}>
          Для защиты данных фамилия и отчество показываются инициалами. Полные
          сведения — в самой справке; при сомнениях обратитесь в учебную часть
          учреждения.
        </p>
      </main>
      <footer className={s.footer}>Blvck.App · проверка справок</footer>
    </div>
  );
}
