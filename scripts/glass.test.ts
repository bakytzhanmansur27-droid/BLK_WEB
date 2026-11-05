import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { GLASS_LITE_ATTR, glassBootScript } from "../lib/glass";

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
