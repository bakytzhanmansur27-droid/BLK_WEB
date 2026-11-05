import { useDataApi } from "@/lib/data/provider";
import type { FileKind } from "@/lib/data";
import { toastDataError } from "@/components/ui/data-error-toast";
import { tr } from "@/lib/i18n";

/** Открыть файл из Storage по временной ссылке (скачивание с исходным именем). */
export function useOpenFile() {
  const api = useDataApi();
  return async function openFile(
    kind: FileKind,
    storagePath: string,
    fileName: string,
  ) {
    // Окно открываем сразу, пока действует жест пользователя, — иначе блокировщик попапов
    const win = window.open("", "_blank");
    // Открытый файл (ссылка Storage) не получает доступа к этой вкладке
    if (win) win.opener = null;
    try {
      const url = await api.getFileUrl(kind, storagePath, fileName);
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (e) {
      win?.close();
      toastDataError(e, tr("common.use_open_file.fayl_ne_otkryt"));
    }
  };
}
