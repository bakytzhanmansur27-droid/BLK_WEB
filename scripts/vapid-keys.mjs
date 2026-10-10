/**
 * Ключи Web Push: пара VAPID (web-push) и секрет рассылки.
 * Запуск: node scripts/vapid-keys.mjs — вывод вставить в .env.local и в
 * Vercel → Settings → Environment Variables. Ключи генерируются один раз:
 * новая пара VAPID отвязывает все подписки (браузеры подпишутся заново
 * при следующем открытии кабинета).
 */
import { randomBytes } from "node:crypto";
import webpush from "web-push";

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
const secret = randomBytes(32).toString("base64url");

console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}
VAPID_PRIVATE_KEY=${privateKey}
VAPID_SUBJECT=mailto:admin@example.com
PUSH_DISPATCH_SECRET=${secret}
CRON_SECRET=${secret}

# VAPID_SUBJECT — ваш адрес для связи (mailto:… или https://…).
# PUSH_DISPATCH_SECRET тот же — в Supabase Vault (push_dispatch_secret).`);
