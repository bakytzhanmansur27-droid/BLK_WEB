/**
 * Контакты владельца платформы — единственное место: лендинг (блоки
 * «Основатель» и «Контакты»), «Связаться с поддержкой» в мобилке.
 */
export const CONTACTS = {
  email: "bakytzhanmansur27@gmail.com",
  whatsapp: {
    label: "+7 707 983 57 32",
    href: "https://wa.me/77079835732",
  },
  telegram: {
    label: "@bktzhvnov",
    href: "https://t.me/bktzhvnov",
  },
  instagram: {
    label: "bktzhvnov",
    href: "https://instagram.com/bktzhvnov",
  },
} as const;

export const EMAIL_HREF = `mailto:${CONTACTS.email}`;
