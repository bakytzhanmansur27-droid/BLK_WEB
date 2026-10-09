import "server-only";

import type { GenerateTestInput, GenerateTestResult } from "./test-generator";

/**
 * Ключ модели — только сервер: переменная без NEXT_PUBLIC_ не попадает в
 * бандл браузера, а «server-only» не даст импортировать модуль в клиент.
 */
export function geminiApiKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || null;
}

/**
 * Генерация через Gemini. TODO: запрос к модели — сюда (PDF/DOCX можно
 * отдавать файлом целиком, без lib/ai/extract-text.ts). Ответ — строго
 * GenerateTestResult; проверить: 4 варианта, correct в пределах, без дублей.
 */
export async function generateWithGemini(
  input: GenerateTestInput,
  apiKey: string,
): Promise<GenerateTestResult> {
  void input;
  void apiKey;
  throw new AiNotReadyError();
}

export class AiNotReadyError extends Error {
  constructor() {
    super("ИИ ещё не подключён — работает демо-режим");
  }
}
