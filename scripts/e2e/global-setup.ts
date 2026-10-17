import { seedE2E } from "./seed";

/** Перед прогоном: данные учреждения E2E — заново (scripts/e2e/seed.ts). */
export default async function globalSetup() {
  if (process.env.E2E_SKIP_SEED) return;
  await seedE2E((line) => console.log(line));
}
