"use client";

import { ErrorScreen } from "@/components/errors/error-screen";

/** Ошибка рендера страницы — экран с «Попробовать снова» вместо белой страницы. */
export default function Error(props: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <ErrorScreen {...props} />;
}
