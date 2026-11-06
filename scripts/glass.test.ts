import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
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
    assert.equal(lite({ deviceMemory: 4, hardwareConcurrency: 8, coarse: true }), true);
    assert.equal(lite({ deviceMemory: 8, hardwareConcurrency: 4, coarse: true }), true);
  });

  it("сильный Android и ПК — полное стекло", () => {
    assert.equal(lite({ deviceMemory: 8, hardwareConcurrency: 8, coarse: true }), false);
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
