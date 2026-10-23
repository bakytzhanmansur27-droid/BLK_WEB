/**
 * Незаконченное, скрытое до пилота. Код остаётся на месте — вернуть
 * раздел: поставить true.
 */
const flags = {
  /** «Цифровой деканат» у студента (заявки и справки — без сервера деканата) */
  deanery: false,
  /** QR в Student ID, «Действителен до …» и подсказки про турникет */
  studentIdQr: false,
  /** «Профиль» в меню преподавателя (раздела пока нет) */
  teacherProfileMenu: false,
  /** /settings → «Профиль»: ФИО, email и роль (в базу не сохраняются) */
  adminProfileFields: false,
  /** /settings → вкладка «Уведомления» (переключатели ни на что не влияют) */
  adminNotifySettings: false,
  /** «Қазақша» в настройках мобилки (перевода интерфейса пока нет) */
  kazakhLanguage: false,
  /** «Недавние выгрузки» в отчётах преподавателя (журнала выгрузок в базе нет) */
  teacherExportHistory: false,
};

export const FEATURES: Readonly<Record<keyof typeof flags, boolean>> = flags;
