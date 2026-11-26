/**
 * Скриптам Node — пустой модуль вместо «server-only». В Next его подставляет
 * сборщик, в Node настоящий пакет бросает при импорте: скрипты, которые берут
 * серверные модули (lib/ai/*, lib/blink/*-server), импортируют этот файл
 * первым. На сборку не влияет — Next его не видит.
 *
 *   import "./support/server-only";   // до импорта серверных модулей
 */
import NodeModule from "node:module";
import { join } from "node:path";

const STUB = join(__dirname, "server-only.stub.js");
const Module = NodeModule as unknown as {
  _resolveFilename: (request: string, ...rest: unknown[]) => string;
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request === "server-only") return STUB;
  return resolve.call(this, request, ...rest);
};
require.cache[STUB] = {
  id: STUB,
  filename: STUB,
  loaded: true,
  exports: {},
  children: [],
  paths: [],
} as unknown as NodeJS.Module;
