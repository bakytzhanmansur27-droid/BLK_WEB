/** Меняйте при несовместимом изменении seed/схемы — старые данные в localStorage сбросятся. */
export const DATA_VERSION = 15;

/** Ключ демо-данных в localStorage (store.ts; useSignOut его не удаляет). */
export const STORAGE_KEY = "blk:data";
