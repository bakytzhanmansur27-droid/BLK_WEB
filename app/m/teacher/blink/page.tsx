import { redirect } from "next/navigation";

/**
 * Blink — экран внутри мобилки (#blink, components/blink/use-blink-open.ts):
 * старый адрес открывает его там.
 */
export default function TeacherBlinkPage() {
  redirect("/m/teacher#blink");
}
