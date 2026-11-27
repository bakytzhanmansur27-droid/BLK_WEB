import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import {
  ACCENT_STORAGE_KEY,
  ACCENTS,
  accentBootScript,
  DEFAULT_INSTITUTION,
  PERSONAL_ACCENT_KEY,
  resolveAccent,
} from "../lib/data/institution";
import { GLASS_LITE_ATTR, glassBootScript } from "../lib/glass";
import { INTRO_PLAY_ATTR, INTRO_SEEN_KEY, introBootScript } from "../lib/pwa";

type Device = {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  coarse?: boolean;
  reducedMotion?: boolean;
  reducedTransparency?: boolean;
};

/** Выполняет boot-скрипт на устройстве: включился ли облегчённый режим. */
function lite(device: Device) {
  let set = false;
  runInNewContext(glassBootScript(), {
    navigator: {
      deviceMemory: device.deviceMemory,
      hardwareConcurrency: device.hardwareConcurrency,
    },
    matchMedia: (query: string) => ({
      matches:
        (query.includes("reduced-motion") && !!device.reducedMotion) ||
        (query.includes("reduced-transparency") &&
          !!device.reducedTransparency) ||
        (query.includes("pointer: coarse") && !!device.coarse),
    }),
    document: {
      documentElement: {
        setAttribute: (name: string) => {
          assert.equal(name, GLASS_LITE_ATTR);
          set = true;
        },
      },
    },
  });
  return set;
}

describe("облегчённый режим стекла", () => {
  it("iPhone в Safari: deviceMemory нет, ядра занижены — режим не включается", () => {
    for (const hardwareConcurrency of [2, 4, 6, 8])
      assert.equal(lite({ hardwareConcurrency, coarse: true }), false);
  });

  it("системные настройки включают его на любом устройстве", () => {
    const iphone = { hardwareConcurrency: 4, coarse: true };
    assert.equal(lite({ ...iphone, reducedMotion: true }), true);
    assert.equal(lite({ ...iphone, reducedTransparency: true }), true);
  });

  it("слабый Android: мало памяти или сенсорный экран и мало ядер", () => {
    assert.equal(
      lite({ deviceMemory: 4, hardwareConcurrency: 8, coarse: true }),
      true,
    );
    assert.equal(
      lite({ deviceMemory: 8, hardwareConcurrency: 4, coarse: true }),
      true,
    );
  });

  it("сильный Android и ПК — полное стекло", () => {
    assert.equal(
      lite({ deviceMemory: 8, hardwareConcurrency: 8, coarse: true }),
      false,
    );
    assert.equal(lite({ deviceMemory: 8, hardwareConcurrency: 4 }), false);
  });
});

describe("заставка: когда играет", () => {
  /** Boot-скрипт заставки на адресе: поставил ли атрибут и запомнил ли сессию. */
  function intro(pathname: string, connection?: object, seen = false) {
    const attrs = new Set<string>();
    const store = new Map(seen ? [[INTRO_SEEN_KEY, "1"]] : []);
    runInNewContext(introBootScript(), {
      location: { pathname },
      navigator: { connection },
      requestAnimationFrame: () => {},
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
      document: {
        documentElement: { setAttribute: (name: string) => attrs.add(name) },
      },
    });
    return { played: attrs.has(INTRO_PLAY_ATTR), marked: store.size > 0 };
  }

  it("все кабинеты, веб и мобилка; один раз за сессию", () => {
    for (const path of [
      "/m/student",
      "/m/teacher",
      "/student",
      "/teacher",
      "/admin",
      "/students",
    ])
      assert.equal(intro(path).played, true, path);
    assert.equal(intro("/m/student", undefined, true).played, false);
  });

  it("вход и отметка не играют, но сессию запоминают", () => {
    for (const path of ["/login", "/m/attend", "/"])
      assert.deepEqual(intro(path), { played: false, marked: true }, path);
  });

  it("Save-Data и 2G/3G пропускают заставку", () => {
    assert.equal(intro("/admin", { saveData: true }).played, false);
    assert.equal(intro("/admin", { effectiveType: "3g" }).played, false);
    assert.equal(intro("/admin", { effectiveType: "4g" }).played, true);
  });
});

describe("акцент и системные списки", () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  /** color-mix(in srgb, a p, b) */
  const mix = (a: string, p: number, b: string) =>
    "#" +
    [1, 3, 5]
      .map((i) => {
        const x = parseInt(a.slice(i, i + 2), 16);
        const y = parseInt(b.slice(i, i + 2), 16);
        return Math.round(x * p + y * (1 - p))
          .toString(16)
          .padStart(2, "0");
      })
      .join("");

  const css = readFileSync("app/globals.css", "utf8");
  const token = (name: string) =>
    new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(css)?.[1] as string;

  it("приоритет: личный → учреждения → по умолчанию", () => {
    assert.equal(resolveAccent("mint", "sand"), "mint");
    assert.equal(resolveAccent(null, "sand"), "sand");
    assert.equal(
      resolveAccent(undefined, undefined),
      DEFAULT_INSTITUTION.accent,
    );
    assert.equal(resolveAccent("#ff0000", "nope"), DEFAULT_INSTITUTION.accent);
  });

  it("boot-скрипт: тот же порядок, личный важнее кеша учреждения", () => {
    const run = (stored: Record<string, string>) => {
      const set: Record<string, string> = {};
      runInNewContext(accentBootScript(), {
        localStorage: { getItem: (k: string) => stored[k] ?? null },
        document: {
          documentElement: {
            style: { setProperty: (k: string, v: string) => (set[k] = v) },
          },
        },
      });
      return set["--color-blk-accent"];
    };
    assert.equal(
      run({ [PERSONAL_ACCENT_KEY]: "mint", [ACCENT_STORAGE_KEY]: "sand" }),
      ACCENTS.mint.accent,
    );
    assert.equal(run({ [ACCENT_STORAGE_KEY]: "sand" }), ACCENTS.sand.accent);
    assert.equal(run({}), undefined);
  });

  it("личный кеш удаляется при выходе, кеш учреждения — нет", () => {
    assert.ok(PERSONAL_ACCENT_KEY.startsWith("blk:"));
    assert.ok(!ACCENT_STORAGE_KEY.startsWith("blk:"));
  });

  it("контраст AA на всех шести пресетах", () => {
    for (const { accent } of Object.values(ACCENTS)) {
      assert.ok(contrast("#1a1014", accent) >= 4.5, `на акценте ${accent}`);
      assert.ok(contrast(accent, "#07070b") >= 4.5, `на фоне ${accent}`);
      const selected = mix(accent, 0.3, token("blk-option-bg"));
      assert.ok(
        contrast(token("blk-option-text"), selected) >= 4.5,
        `выбранный пункт ${accent}`,
      );
    }
    assert.ok(
      contrast(token("blk-option-muted"), token("blk-option-bg")) >= 4.5,
      "disabled-пункт",
    );
  });

  it("список: base-select — только с мышью, цвета option — одно правило", () => {
    const desktop = css.indexOf("@media (hover: hover) and (pointer: fine)");
    assert.ok(
      desktop >= 0 && desktop < css.indexOf("appearance: base-select;"),
    );
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? files(join(dir, e.name))
          : e.name.endsWith(".tsx")
            ? [join(dir, e.name)]
            : [],
      );
    const own = [...files("app"), ...files("components")].filter((f) =>
      /<option[^>]*\bclassName=/.test(readFileSync(f, "utf8")),
    );
    assert.deepEqual(own, []);
  });

  it("веб-кабинеты не ведут на экраны мобилки", () => {
    for (const f of [
      "components/student/overview-tab.tsx",
      "components/student/student-portal.tsx",
      "components/teacher/teacher-dashboard.tsx",
    ])
      assert.doesNotMatch(readFileSync(f, "utf8"), /MOBILE_HOME\}#|"\/m\//);
  });
});

/** Правила CSS, селектор которых содержит один из классов: [селектор, тело]. */
function cssRules(source: string, classes: string[]) {
  const out: [string, string][] = [];
  const plain = source.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim();
    if (classes.some((c) => selector.includes(c))) out.push([selector, m[2]]);
  }
  return out;
}

describe("шапка Blink: без размытия над заголовком", () => {
  const glass = readFileSync("app/glass.css", "utf8");
  const entry = readFileSync("components/blink/blink-entry.tsx", "utf8");
  const header = entry.slice(
    entry.indexOf("export function BlinkHeader"),
    entry.indexOf("export const BLINK_ROOT"),
  );

  it("подложка, полоса статус-бара и шапка — без filter / backdrop-filter / mask", () => {
    const rules = cssRules(glass, [
      ".g-header-blink",
      ".g-blink-statusbar",
    ]);
    assert.ok(rules.length >= 3);
    for (const [selector, body] of rules)
      assert.doesNotMatch(
        body,
        /(^|[\s;])(-webkit-)?(backdrop-filter|filter|mask|mask-image|transform|will-change|isolation)\s*:/,
        selector,
      );
  });

  it("полоса под статус-баром — fixed со сплошным background-color", () => {
    const [[, body]] = cssRules(glass, [".g-blink-statusbar"]);
    assert.match(body, /position:\s*fixed/);
    assert.match(body, /height:\s*env\(safe-area-inset-top/);
    assert.match(body, /background-color:/);
    assert.doesNotMatch(body, /gradient/);
  });

  it("в разметке шапки нет классов размытия, масок, прозрачности и анимаций", () => {
    assert.ok(header.includes("data-blink-statusbar"));
    assert.doesNotMatch(
      header,
      /backdrop-blur|\bblur-|\bmask-|\bopacity-|\bisolate\b|will-change|\banimate-|\btransform\b|translate-|\bscale-/,
    );
  });

  it("корень экрана чата — без transform и фильтров (иначе fixed и слои меняются)", () => {
    const root = entry.match(/export const BLINK_ROOT =\s*"([^"]+)"/)![1];
    assert.doesNotMatch(root, /blur|mask|opacity|transform|translate|scale|isolate/);
  });
});
