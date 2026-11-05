import { dictionaryFiles, dictionaryScript } from "@/lib/i18n/catalog";

export const dynamic = "force-static";
export const dynamicParams = false;

export const generateStaticParams = () => dictionaryFiles();

/** Словарь языка и роли: кешируется навсегда, в имени — хэш содержимого. */
export async function GET(
  _: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const script = dictionaryScript((await params).file);
  if (!script) return new Response(null, { status: 404 });
  return new Response(script, {
    headers: { "Content-Type": "application/javascript; charset=utf-8" },
  });
}
