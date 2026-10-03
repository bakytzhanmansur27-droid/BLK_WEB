"use client";

import { useEffect, useState } from "react";

/** Поля, для которых телефон открывает клавиатуру. */
function isTextField(el: Element | null) {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)
    return true;
  if (el instanceof HTMLInputElement)
    return ![
      "checkbox",
      "radio",
      "range",
      "file",
      "color",
      "button",
      "submit",
      "reset",
      "image",
      "hidden",
    ].includes(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

/**
 * Открыта ли экранная клавиатура: фокус в текстовом поле на сенсорном
 * устройстве или видимая область заметно меньше окна (iOS/Android сжимают
 * visualViewport). На компьютере с мышью — всегда false.
 */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)");
    const viewport = window.visualViewport;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const update = () => {
      clearTimeout(timer);
      // Переход между полями: blur и focus приходят подряд — ждём
      timer = setTimeout(() => {
        const focused = isTextField(document.activeElement);
        const shrunk =
          viewport !== null &&
          viewport !== undefined &&
          window.innerHeight - viewport.height > 150;
        setOpen(focused && (coarse.matches || shrunk));
      }, 50);
    };

    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    viewport?.addEventListener("resize", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      viewport?.removeEventListener("resize", update);
    };
  }, []);

  return open;
}
