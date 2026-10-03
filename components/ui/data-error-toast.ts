import { toast } from "sonner";
import { DataError } from "@/lib/data";

/**
 * Показать ошибку слоя данных тостом. Не-DataError пробрасывается дальше —
 * это баг, а не сбой сети/БД.
 */
export function toastDataError(e: unknown, title?: string) {
  if (!(e instanceof DataError)) throw e;
  if (title) toast.error(title, { description: e.message });
  else toast.error(e.message);
}
