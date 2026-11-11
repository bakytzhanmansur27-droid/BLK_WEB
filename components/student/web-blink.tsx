"use client";

import { StudentBlink } from "@/components/student-mobile/blink";
import type { BlinkScreenProps } from "@/components/blink/blink-screen";

/**
 * Blink в веб-кабинете (/student#blink): тот же экран и те же данные, что в
 * мобилке, колонка шире.
 */
export function WebBlink(props: Pick<BlinkScreenProps, "actions" | "active">) {
  return <StudentBlink wide {...props} />;
}
