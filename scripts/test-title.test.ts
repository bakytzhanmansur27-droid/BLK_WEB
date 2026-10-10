/**
 * Название теста по умолчанию в мастере «Создать с ИИ»:
 * «Дисциплина: тема или первые слова материала», не имя файла.
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultTestTitle } from "../lib/ai/test-generator";

const body =
  "Граф — это множество вершин и рёбер. Обход в ширину использует очередь. ".repeat(
    8,
  );

describe("defaultTestTitle", () => {
  const cases: [string, string, string][] = [
    ["Алгоритмы", `Тема: Обход графов\n\n${body}`, "Алгоритмы: Обход графов"],
    [
      "Алгоритмы",
      `Лекция 5. Графы и деревья\n${body}`,
      "Алгоритмы: Графы и деревья",
    ],
    ["Алгоритмы", `1. Поиск в ширину\n${body}`, "Алгоритмы: Поиск в ширину"],
    [
      "Философия",
      `Тақырып: Логика негіздері\n${body}`,
      "Философия: Логика негіздері",
    ],
    ["Алгоритмы", body, "Алгоритмы: Граф — это множество вершин и…"],
    ["", `Тема: Графы\n${body}`, "Тест: Графы"],
    ["Алгоритмы", "   ", "Алгоритмы: тест"],
  ];
  for (const [subject, text, expected] of cases)
    it(expected, () => assert.equal(defaultTestTitle(subject, text), expected));
});
