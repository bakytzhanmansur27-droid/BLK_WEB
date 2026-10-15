/**
 * Локальные данные пользователя на устройстве — при выходе (useSignOut):
 * все ключи blk:* (история Blink blk:blink-chat:*, ник/настройки демо,
 * QR-сессии, черновики тестов) и sessionStorage. keep — ключ, который
 * оставить (в демо-режиме blk:data — сама демо-база).
 */
export function clearLocalData(
  local: Storage,
  session: Storage | null,
  keep?: string,
) {
  try {
    const keys = Array.from({ length: local.length }, (_, i) => local.key(i));
    for (const key of keys)
      if (key?.startsWith("blk:") && key !== keep) local.removeItem(key);
    session?.clear();
  } catch {
    // Хранилище недоступно — чистить нечего
  }
}
