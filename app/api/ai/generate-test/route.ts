import { NextResponse } from "next/server";
import {
  AiNotReadyError,
  generateWithGemini,
  geminiApiKey,
} from "@/lib/ai/server";
import {
  generateTestInputError,
  MAX_SOURCE_CHARS,
  type GenerateTestInput,
} from "@/lib/ai/test-generator";
import { logError } from "@/lib/supabase/errors";
import { requireRole } from "@/lib/supabase/route-auth";

/**
 * POST { groupId, subjectId, sourceText, count, difficulty, language, type }
 * — вопросы теста от ИИ. Только преподаватель и только для своей группы ×
 * дисциплины (teaches_subject, как RLS тестов). Пока ИИ не подключён — 501:
 * клиент работает на demoEngine (lib/ai/test-generator.ts).
 */
export async function POST(request: Request) {
  const auth = await requireRole(request, "teacher");
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as
    | (Partial<GenerateTestInput> & { groupId?: unknown; subjectId?: unknown })
    | null;
  if (
    !body ||
    typeof body.groupId !== "string" ||
    typeof body.subjectId !== "string" ||
    typeof body.sourceText !== "string" ||
    typeof body.subject !== "string" ||
    body.sourceText.length > MAX_SOURCE_CHARS * 2
  )
    return NextResponse.json({ error: "Неверный запрос" }, { status: 400 });

  const input: GenerateTestInput = {
    sourceText: body.sourceText.slice(0, MAX_SOURCE_CHARS),
    subject: body.subject.slice(0, 200),
    count: Number(body.count),
    difficulty: body.difficulty!,
    language: body.language!,
    type: body.type!,
  };
  const invalid = generateTestInputError(input);
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });

  const { data: teaches } = await auth.supabase.rpc("teaches_subject", {
    p_group_id: body.groupId,
    p_subject_id: body.subjectId,
  });
  if (teaches !== true)
    return NextResponse.json(
      { error: "Вы не ведёте эту дисциплину у выбранной группы" },
      { status: 403 },
    );

  const apiKey = geminiApiKey();
  if (!apiKey)
    return NextResponse.json(
      { error: new AiNotReadyError().message },
      { status: 501 },
    );
  try {
    return NextResponse.json(await generateWithGemini(input, apiKey));
  } catch (e) {
    if (e instanceof AiNotReadyError)
      return NextResponse.json({ error: e.message }, { status: 501 });
    logError("ai/generate-test", e);
    return NextResponse.json(
      { error: "Не удалось сгенерировать тест — попробуйте ещё раз" },
      { status: 502 },
    );
  }
}
