"use client";

import { forwardRef, useId } from "react";
import type { ChangeEvent, ClipboardEvent, InputHTMLAttributes, KeyboardEvent, ReactNode } from "react";
import { cleanAmount } from "@/lib/currency-input";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  prefix?: string;
  hint?: ReactNode;
}

/** Keeps letters, signs and extra decimals out of an amount box. A refused key leaves the caret where it was. */
function amountHandlers({ value, type, onChange, onKeyDown, onPaste }: InputHTMLAttributes<HTMLInputElement>) {
  return {
    onChange(event: ChangeEvent<HTMLInputElement>) {
      const field = event.target;
      const raw = field.value;
      const clean = cleanAmount(raw);
      // A number box reports "" for text it cannot read, so only real text is rewritten.
      if (clean !== raw) {
        const caret = field.selectionStart;
        const typed = (event.nativeEvent as InputEvent).data?.length === 1;
        const refused = typed && clean.length < raw.length;
        field.value = refused ? String(value ?? "") : clean;
        if (caret !== null) {
          const next = refused ? caret - 1 : cleanAmount(raw.slice(0, caret)).length;
          field.setSelectionRange(next, next);
        }
        if (refused) return;
      }
      onChange?.(event);
    },
    onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
      if (type === "number" && ["e", "E", "+", "-"].includes(event.key)) event.preventDefault();
      onKeyDown?.(event);
    },
    onPaste(event: ClipboardEvent<HTMLInputElement>) {
      onPaste?.(event);
      if (type !== "number") return;
      // A number box would drop "$1,000" whole, so the cleaned amount is put in instead.
      event.preventDefault();
      const field = event.currentTarget;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
        .call(field, cleanAmount(event.clipboardData.getData("text")));
      field.dispatchEvent(new Event("input", { bubbles: true }));
    },
  };
}

const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, prefix, hint, id, className, "aria-describedby": describedBy, ...rest },
  ref
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = error ? `${inputId}-error` : undefined;
  const hintId = hint ? `${inputId}-hint` : undefined;

  return (
    <div className="w-full">
      {label ? (
        <label
          htmlFor={inputId}
          className="mb-1.5 block text-sm font-medium text-gray-700"
        >
          {label}
        </label>
      ) : null}
      <div className="relative flex items-center">
        {prefix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 select-none text-(--ante-field-hint)"
          >
            {prefix}
          </span>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={[errorId, hintId, describedBy].filter(Boolean).join(" ") || undefined}
          className={[
            "h-11 w-full rounded-lg border bg-(--ante-surface) px-3 text-gray-900 placeholder:text-(--ante-field-hint) transition",
            "focus:outline-none focus:border-gray-950 focus:ring-2",
            error
              ? "border-red-700 focus:ring-red-700/20"
              : "border-(--ante-field-border) focus:ring-gray-950/10",
            prefix ? "pl-8" : "",
            className ?? "",
          ].join(" ")}
          {...rest}
          {...(rest.inputMode === "decimal" ? amountHandlers(rest) : {})}
        />
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {hint ? <div id={hintId} className="mt-1.5 text-sm leading-5 text-(--ante-field-hint)">{hint}</div> : null}
    </div>
  );
});

Input.displayName = "Input";

export default Input;
