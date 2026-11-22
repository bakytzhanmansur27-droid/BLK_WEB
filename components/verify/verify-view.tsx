import { Clock, SearchX, ShieldCheck, ShieldX } from "lucide-react";
import Link from "next/link";
import { BlkMark } from "@/components/brand/BlkMark";
import type { VerifyResult } from "@/lib/certificates/verify";
import s from "./verify.module.css";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** «2026-10-30» → «30.10.2026» */
const ruDate = (iso: string) => iso.split("-").reverse().join(".");

function Wordmark() {
  return (
    <Link href="/" aria-label="Blvck.App" className={s.wordmark}>
      <BlkMark size={28} />
      <span className={s.wordmarkText}>
        <span aria-hidden className={s.metal}>
          Blvck
        </span>
        <span aria-hidden className={s.dot} />
        <span aria-hidden className={`${s.metal} ${s.metalRose}`}>
          App
        </span>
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
        aria-label={tr("common.verify_view.rezultat_proverki")}
        className={`${s.card} ${valid ? s.valid : s.revoked}`}
      >
        <div className={s.status}>
          <span className={s.statusIcon}>
            <Icon size={24} strokeWidth={1.75} aria-hidden />
          </span>
          <div>
            <p className={s.statusTitle}>
              {valueLabel(valid ? tr("common.verify_view.deystvitelna") : tr("common.verify_view.annulirovana"))}
            </p>
            <p className={s.statusText}>
              {valueLabel(valid
                ? tr("common.verify_view.spravka_vydana_uchebnym_zavedeniem_i")
                : tr("common.verify_view.spravka_otozvana_uchebnym_zavedeniem_i"))}
            </p>
          </div>
        </div>
        <dl className={s.fields}>
          <div className={s.wide}>
            <dt>{tr("common.verify_view.uchrezhdenie")}</dt>
            <dd>{result.institution}</dd>
          </div>
          <div>
            <dt>{tr("common.verify_view.nomer")}</dt>
            <dd>№ {result.number}</dd>
          </div>
          <div>
            <dt>{tr("common.verify_view.data_vydachi")}</dt>
            <dd>{ruDate(result.issuedAt)}</dd>
          </div>
          <div className={s.wide}>
            <dt>{tr("common.verify_view.student")}</dt>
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
      aria-label={tr("common.verify_view.rezultat_proverki")}
      className={`${s.card} ${limited ? s.limited : s.missing}`}
    >
      <div className={s.status} style={{ borderBottom: 0 }}>
        <span className={s.statusIcon}>
          <Icon size={24} strokeWidth={1.75} aria-hidden />
        </span>
        <div>
          <p className={s.statusTitle}>
            {valueLabel(result.status === "not_found"
              ? tr("common.route.spravka_ne_naydena")
              : limited
                ? tr("common.verify_view.slishkom_mnogo_proverok")
                : tr("common.route.proverka_vremenno_nedostupna"))}
          </p>
          <p className={s.statusText}>
            {valueLabel(result.status === "not_found"
              ? tr("common.verify_view.proverte_kod_on_napechatan_pod")
              : limited
                ? tr("common.verify_view.podozhdite_minutu_i_otkroyte_stranicu")
                : tr("common.verify_view.poprobuyte_pozzhe"))}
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
    <div data-selectable className={`${s.root} ${fontClass}`}>
      <header className={s.header}>
        <Wordmark />
        <span className={s.kicker}>{tr("common.verify_view.proverka_dokumentov")}</span>
      </header>
      <main className={s.main}>
        <h1 className={s.h1}>{tr("common.verify_view.proverka_podlinnosti_spravki")}</h1>
        <p className={s.lead}>
          {tr("common.verify_view.spravki_iz_blvck_app_soderzhat")}
        </p>

        {result && <Result result={result} />}

        <form action="/verify" method="get" className={s.form}>
          <label htmlFor="verify-code" className={s.label}>
            {valueLabel(result ? tr("common.verify_view.proverit_druguyu_spravku") : tr("common.verify_view.kod_proverki_so_spravki"))}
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
            placeholder={tr("common.verify_view.naprimer_7k3qxw9m2pzr4tb8hc6d")}
            className={s.input}
          />
          <button type="submit" className={s.button}>
            {tr("common.verify_view.proverit")}
          </button>
        </form>

        <p className={s.note}>
          {tr("common.verify_view.dlya_zaschity_dannyh_familiya_i")}
        </p>
      </main>
      <footer className={s.footer}>{tr("common.verify_view.blvck_app_proverka_spravok")}</footer>
    </div>
  );
}
