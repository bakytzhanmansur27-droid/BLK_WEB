import type { ComponentProps } from "react";
import { Field, fieldClass } from "@/components/ui/modal";

type FieldProps = { label: string; error?: string };

/** Текстовое поле с подписью и ошибкой — поверх Field и fieldClass. */
export function TextField({
  label,
  error,
  className = "",
  ...props
}: FieldProps & ComponentProps<"input">) {
  return (
    <Field label={label} error={error}>
      <input {...props} className={`${fieldClass} ${className}`} />
    </Field>
  );
}

/** Многострочное поле. */
export function TextAreaField({
  label,
  error,
  className = "",
  ...props
}: FieldProps & ComponentProps<"textarea">) {
  return (
    <Field label={label} error={error}>
      <textarea {...props} className={`${fieldClass} resize-y ${className}`} />
    </Field>
  );
}

/** Выбор из списка. */
export function SelectField({
  label,
  error,
  className = "",
  children,
  ...props
}: FieldProps & ComponentProps<"select">) {
  return (
    <Field label={label} error={error}>
      <select {...props} className={`${fieldClass} ${className}`}>
        {children}
      </select>
    </Field>
  );
}
