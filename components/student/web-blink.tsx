"use client";

import { StudentBlink } from "@/components/student-mobile/blink";
import { MyProfileProvider } from "@/components/student-mobile/my-profile";
import type { BlinkScreenProps } from "@/components/blink/blink-screen";

/**
 * Blink в веб-кабинете (/student#blink): тот же экран и те же данные, что в
 * мобилке, колонка шире. Ник — свой MyProfileProvider: в вебе его нет выше.
 */
export function WebBlink(props: Pick<BlinkScreenProps, "actions" | "active">) {
  return (
    <MyProfileProvider>
      <StudentBlink wide {...props} />
    </MyProfileProvider>
  );
}
