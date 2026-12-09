import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import {
  ACCENT_STORAGE_KEY,
  ACCENTS,
  accentBootScript,
  accentGlow,
  accentNeon,
  accentVars,
  BRAND,
  accentFill,
  accentNeutral,
  accentOn,
  DEFAULT_INSTITUTION,
  PERSONAL_ACCENT_KEY,
  resolveAccent,
} from "../lib/data/institution";
import { GLASS_LITE_ATTR, glassBootScript } from "../lib/glass";
import {
  CARD_SCRIM,
  cardOver,
  dimmedLayer,
  grayLuminance,
  ISLAND_SCRIM,
  PHOTO_MIN_DIM,
  photoFloorDim,
} from "../lib/background-prefs";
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

  const glass = readFileSync("app/glass.css", "utf8");
  /** Цвет подписи активной вкладки острова и чипов-текста (--g-accent-soft). */
  const accentSoft = (id: keyof typeof ACCENTS) => {
    if (!accentNeutral(id)) return mix(ACCENTS[id].accent, 0.62, "#ffffff");
    // Своё значение у белого, иначе — общий блок трёх нейтральных
    const soft = (selector: string) =>
      /--g-accent-soft: (#[0-9a-f]{6})/.exec(ruleBody(selector))?.[1];
    return (
      id === "white"
        ? soft(`html[data-blk-accent="white"] [data-glass] {`)
        : soft(`html[data-blk-accent="gray"] [data-glass],`)
    ) as string;
  };
  /** Тело правила CSS по началу селектора. */
  const ruleBody = (selector: string) => {
    const start = glass.indexOf(selector);
    assert.ok(start >= 0, selector);
    return glass.slice(glass.indexOf("{", start), glass.indexOf("}", start));
  };
  /** Худший фон острова над фото: белый лист с его порогом затемнения. */
  const islandOverWhitePhoto = () => {
    const layer = dimmedLayer(255, photoFloorDim(255));
    const island = layer * (1 - ISLAND_SCRIM) + 6 * ISLAND_SCRIM;
    return grayLuminance(island + (255 - island) * 0.07);
  };
  const ratio = (a: number, b: number) =>
    (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

  it("контраст AA на всех пресетах, с фото и без", () => {
    const island = islandOverWhitePhoto();
    for (const id of Object.keys(ACCENTS) as (keyof typeof ACCENTS)[]) {
      const { accent } = ACCENTS[id];
      // Кнопки, чипы, активные вкладки: текст на заливке акцента
      assert.ok(
        contrast(accentOn(id), accentFill(id)) >= 4.5,
        `текст на акценте ${id}`,
      );
      // Текст и иконки цвета акцента на тёмном фоне
      assert.ok(contrast(accent, "#07070b") >= 4.5, `на фоне ${id}`);
      // Подпись активной вкладки острова: без фото (тёмный) и над белым фото
      const soft = accentSoft(id);
      assert.ok(contrast(soft, "#07070b") >= 4.5, `остров ${id}`);
      assert.ok(ratio(luminance(soft), island) >= 4.5, `остров над фото ${id}`);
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
    // Неактивные подписи острова над белым фото
    assert.ok(ratio(luminance("#c5c8d4"), island) >= 4.5, "подписи острова");
  });

  it("Серый, Белый, Чёрный: нейтральные, белый — не #fff, текст на белом тёмный", () => {
    for (const id of ["gray", "white", "black"] as const) {
      assert.equal(accentNeutral(id), true);
      assert.ok(
        glass.includes(`html[data-blk-accent="${id}"] [data-glass]`),
        id,
      );
    }
    assert.notEqual(ACCENTS.white.accent.toLowerCase(), "#ffffff");
    assert.ok(luminance(accentOn("white")) < 0.05);
    assert.ok(luminance(accentOn("black")) > 0.8);
  });

  it("розовый бренда: три значения в одном месте, неон от них", () => {
    assert.deepEqual(
      [BRAND.accent, BRAND.light, BRAND.deep],
      ["#f47fc4", "#f59bd8", "#e05aae"],
    );
    // Пресет по умолчанию («Как в учреждении») — бренд
    assert.equal(DEFAULT_INSTITUTION.accent, "rose");
    assert.equal(resolveAccent(null, DEFAULT_INSTITUTION.accent), "rose");
    const rose = ACCENTS.rose;
    assert.deepEqual(
      [rose.accent, rose.hover, rose.deep],
      [BRAND.accent, BRAND.light, BRAND.deep],
    );
    // Сердцевина неона — светлый, свечение — тёмный
    assert.equal(accentNeon("rose"), BRAND.light);
    assert.equal(accentGlow("rose"), BRAND.deep);
    // Значения до гидратации (globals.css) — те же
    const root = (name: string) =>
      new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css)?.[1];
    assert.equal(root("color-blk-accent"), BRAND.accent);
    assert.equal(root("blk-accent-hover"), BRAND.light);
    assert.equal(root("blk-accent-deep"), BRAND.deep);
    assert.equal(root("blk-accent-neon"), BRAND.light);
    assert.equal(root("blk-accent-glow"), BRAND.deep);
    // glass.css берёт неон бренда из переменных, иначе считает от акцента
    assert.match(glass, /--g-neon: var\(\s*--blk-accent-neon,/);
    assert.match(glass, /--g-glow: var\(\s*--blk-accent-glow,/);
    // Остальные пресеты — свои цвета, неон не наследуют от бренда
    for (const id of Object.keys(ACCENTS) as (keyof typeof ACCENTS)[]) {
      if (id === "rose") continue;
      assert.notEqual(ACCENTS[id].accent, BRAND.accent, id);
      assert.equal(accentVars(id)["--blk-accent-neon"], "initial", id);
      assert.equal(accentVars(id)["--blk-accent-glow"], "initial", id);
    }
    // Boot-скрипт ставит неон пресета (у других — сбрасывает)
    for (const [id, neon] of [
      ["rose", BRAND.light],
      ["mint", "initial"],
    ] as const) {
      const set: Record<string, string> = {};
      runInNewContext(accentBootScript(), {
        localStorage: {
          getItem: (k: string) => (k === ACCENT_STORAGE_KEY ? id : null),
        },
        document: {
          documentElement: {
            style: { setProperty: (k: string, v: string) => (set[k] = v) },
            setAttribute: () => {},
          },
        },
      });
      assert.equal(set["--blk-accent-neon"], neon, id);
    }
  });

  it("опасные кнопки: одна красная #ff5c6c везде, текст #1a1014, не похожа на акцент", () => {
    const DANGER = "#ff5c6c";
    const DANGER_HOVER = "#ff8a94";
    const DANGER_TEXT = "#1a1014";
    const modal = readFileSync("components/ui/modal.tsx", "utf8");
    const cls = /export const dangerButtonClass =\s*"([^"]+)"/.exec(modal)?.[1];
    assert.ok(cls, "dangerButtonClass в components/ui/modal.tsx");
    assert.ok(cls.includes(`bg-[${DANGER}]`));
    assert.ok(cls.includes(`hover:bg-[${DANGER_HOVER}]`));
    assert.ok(cls.includes(`text-[${DANGER_TEXT}]`));
    assert.ok(!cls.includes("blk-on-accent"), "текст не от акцента");

    const tsx = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? tsx(join(dir, e.name))
          : e.name.endsWith(".tsx")
            ? [join(dir, e.name)]
            : [],
      );
    const files = [...tsx("components"), ...tsx("app")];
    // Кнопки удаления — только общим классом: своих сплошных красных кнопок
    // с текстом нет (полоски и индикаторы без текста — можно)
    const own = files
      .filter((file) => !/[\\/]ui[\\/]modal\.tsx$/.test(file))
      .flatMap((file) =>
        (
          readFileSync(file, "utf8").match(
            /["`][^"`]*bg-\[#ff5c6c\](?!\/)[^"`]*["`]/g,
          ) ?? []
        )
          .filter((c) => /text-(\[#|\(--)/.test(c))
          .map(() => file),
      );
    assert.deepEqual(
      own,
      [],
      "сплошная красная кнопка не через dangerButtonClass",
    );
    const users = files.filter((file) =>
      /className=\{dangerButtonClass\}/.test(readFileSync(file, "utf8")),
    );
    assert.ok(users.length >= 6, "кнопки удаления найдены");
    // Прежние розоватые «опасные» цвета не вернулись
    for (const file of [...files, "app/glass.css", "app/globals.css"])
      assert.doesNotMatch(
        readFileSync(file, "utf8"),
        /#ff5c8a|#ff8fae|#ffb3c7|#ffc2d3|#ffc2d2|#ffa3b8/i,
        file,
      );

    // Контраст текста на заливке и при наведении
    for (const bg of [DANGER, DANGER_HOVER])
      assert.ok(contrast(DANGER_TEXT, bg) >= 4.5, `текст на ${bg}`);
    // Не совпадает с акцентом: ΔE (CIE76) с заливкой любого пресета, в том
    // числе розового бренда (прежний #ff5c8a против него — 28, «почти тот же»)
    const lab = (hex: string) => {
      const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      const f = (t: number) =>
        t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
      const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
      const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
      const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    };
    const deltaE = (a: string, b: string) => {
      const [p, q] = [lab(a), lab(b)];
      return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    };
    assert.ok(deltaE("#ff5c8a", BRAND.accent) < 35, "порог отличает старый");
    for (const id of [null, ...Object.keys(ACCENTS)] as (
      keyof typeof ACCENTS | null
    )[]) {
      const accent = resolveAccent(id, DEFAULT_INSTITUTION.accent);
      const name = id ?? "учреждение";
      assert.ok(deltaE(DANGER, accentFill(accent)) >= 35, `${name}: заливка`);
      assert.ok(
        deltaE(DANGER_HOVER, accentFill(accent)) >= 20,
        `${name}: наведение`,
      );
    }
    for (const brand of [BRAND.accent, BRAND.light, BRAND.deep])
      assert.ok(deltaE(DANGER, brand) >= 35, `бренд ${brand}`);
  });

  it("модель фото = app/glass.css: затемнения карточек и острова", () => {
    const rule = ruleBody("html[data-student-bg] [data-glass],");
    assert.ok(rule.includes(`--g-scrim: rgba(6, 6, 10, ${CARD_SCRIM});`));
    assert.ok(
      rule.includes(`--g-scrim-island: rgba(6, 6, 10, ${ISLAND_SCRIM});`),
    );
    // Тёмное фото — общий минимум, белое — выше; фон карточки держит AA для белого текста
    assert.equal(photoFloorDim(0), PHOTO_MIN_DIM);
    for (const v of [0, 128, 200, 255]) {
      const card = grayLuminance(cardOver(dimmedLayer(v, photoFloorDim(v))));
      assert.ok(ratio(luminance("#f3f3f5"), card) >= 4.5, `фото ${v}`);
    }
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
    const rules = cssRules(glass, [".g-header-blink", ".g-blink-statusbar"]);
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
    assert.doesNotMatch(
      root,
      /blur|mask|opacity|transform|translate|scale|isolate/,
    );
  });
});

describe("Главная и шапки экранов студента: без мигания и мутного текста", () => {
  const glass = readFileSync("app/glass.css", "utf8");
  const keyframes = (name: string) => {
    const start = glass.indexOf(`@keyframes ${name} {`);
    assert.ok(start >= 0, name);
    let depth = 0;
    for (let i = glass.indexOf("{", start); i < glass.length; i++) {
      if (glass[i] === "{") depth++;
      if (glass[i] === "}" && --depth === 0) return glass.slice(start, i);
    }
    return "";
  };

  it("появление экрана — без opacity (иначе стекло карточек внутри мигает)", () => {
    assert.doesNotMatch(keyframes("g-enter"), /opacity/);
  });

  it("за плитками Главной нет слоя с backdrop-filter (g-saturate)", () => {
    for (const f of [
      "components/student-mobile/screens.tsx",
      "components/teacher-mobile/today-screen.tsx",
      "app/glass.css",
    ])
      assert.doesNotMatch(readFileSync(f, "utf8"), /g-saturate/, f);
  });

  it("шапка экрана — не sticky, подложка студента без размытия и масок", () => {
    const header = readFileSync("components/glass/screen-header.tsx", "utf8");
    assert.doesNotMatch(header, /className="[^"]*\bsticky\b/);
    const [[, body]] = cssRules(glass, ["[data-student] .g-header::before"]);
    assert.match(body, /backdrop-filter:\s*none/);
    assert.match(body, /mask-image:\s*none/);
  });
});

describe("переходы между экранами мобилки: живые слои, только transform и opacity", () => {
  const swipe = readFileSync(
    "components/student-mobile/use-swipe-nav.ts",
    "utf8",
  );
  const nav = readFileSync(
    "components/student-mobile/screen-history.ts",
    "utf8",
  );

  it("свайп двигает экран без прозрачности", () => {
    assert.doesNotMatch(swipe, /style\.opacity|opacity\s*\$\{/);
  });

  it("уходящий экран — живой узел, без снимков и клонов DOM", () => {
    assert.doesNotMatch(nav, /cloneNode|ghost/i);
  });

  it("в кадрах анимаций — только transform и opacity", () => {
    const keys = [...nav.matchAll(/\[\s*\{\s*(\w+):/g)].map((m) => m[1]);
    assert.ok(keys.length >= 4, "кадры анимаций найдены");
    for (const k of keys) assert.match(k, /^(transform|opacity)$/, k);
  });

  it("старт — после двух кадров (слои нарисованы), конец — по окончании анимации", () => {
    assert.match(nav, /requestAnimationFrame\(\(\) =>\s*requestAnimationFrame/);
    assert.match(nav, /\.finished\)\)\.then\(finish, finish\)/);
  });

  it("свайп снимает transform по окончании анимации, не по таймеру", () => {
    assert.doesNotMatch(swipe, /setTimeout\(\s*clear/);
    assert.match(swipe, /\.finished\.then/);
  });

  it("на время перехода — без backdrop-filter в слоях экранов, без повторного g-enter", () => {
    const css = readFileSync("app/glass.css", "utf8");
    const [[, body]] = cssRules(css, [
      "html[data-nav] [data-glass] main[data-nav-pane]",
    ]);
    assert.match(body, /--g-backdrop:\s*none/);
    assert.match(body, /--g-backdrop-header:\s*none/);
    assert.match(
      css,
      /\[data-glass\] :not\(\[data-nav-pane\]\) > \[data-screen\]:not\(\[hidden\]\)\s*\{\s*animation: g-enter/,
    );
  });

  it("без View Transitions API (WebKit падал на нём при первом показе экрана)", () => {
    assert.doesNotMatch(nav, /startViewTransition\(/);
  });
});
