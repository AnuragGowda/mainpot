import { useId, type ClipboardEventHandler, type KeyboardEventHandler, type Ref } from "react";

export default function TemplateTextField({
  label, id: inputId, value, onChange, maxLength, disabled, fieldRef, hideLabel, describedBy, hint, error, required, submitOnEnter = typeof maxLength === "number", onKeyDown, onPaste,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  disabled?: boolean;
  fieldRef?: Ref<HTMLTextAreaElement>;
  id?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  submitOnEnter?: boolean;
  hideLabel?: boolean;
  describedBy?: string;
  onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>;
  onPaste?: ClipboardEventHandler<HTMLTextAreaElement>;
}) {
  const autoId = useId();
  const id = inputId ?? autoId;
  const errorId = error ? `${id}-error` : undefined;
  const hintId = hint ? `${id}-hint` : undefined;
  const sizing = "col-start-1 row-start-1 min-w-0 w-full min-h-11 wrap-anywhere whitespace-pre-wrap rounded-lg border px-3 py-2 leading-6";

  return (
    <div className="min-w-0">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1.5 block text-sm font-medium text-gray-700"}>{label}</label>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
        {/* Size the editable field to its wrapped value, including a trailing blank line. */}
        <div aria-hidden="true" dir="auto" className={`${sizing} invisible`}>{value}{"\u200b"}</div>
        <textarea
          ref={fieldRef}
          id={id}
          dir="auto"
          rows={1}
          aria-invalid={error ? true : undefined}
          aria-describedby={[errorId, hintId, describedBy].filter(Boolean).join(" ") || undefined}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          required={required}
          onChange={(event) => onChange(event.target.value)}
          onPaste={onPaste}
          onKeyDown={onKeyDown ?? (submitOnEnter ? (event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          } : undefined)}
          className={`${sizing} resize-none bg-(--ante-surface) text-gray-900 focus:ring-2 focus:outline-none ${error ? "border-red-700 focus:ring-red-700/20" : "border-(--ante-field-border) focus:border-gray-950 focus:ring-gray-950/10"}`}
        />
      </div>
      {error ? <p id={errorId} role="alert" className="mt-1 text-sm text-red-700">{error}</p> : null}
      {hint ? <p id={hintId} className="mt-1 text-sm text-(--ante-field-hint)">{hint}</p> : null}
    </div>
  );
}
