import type { ClipboardEventHandler } from "react";

/** A one-line field that wraps a long value instead of scrolling it. Enter submits. */
export default function WrappingTextField({ label, id, value, onChange, disabled, error, onPaste }: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  onPaste?: ClipboardEventHandler<HTMLTextAreaElement>;
}) {
  const errorId = error ? `${id}-error` : undefined;
  const sizing = "col-start-1 row-start-1 min-w-0 w-full min-h-11 wrap-anywhere whitespace-pre-wrap rounded-lg border px-3 py-2 leading-6";

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-gray-700">{label}</label>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
        {/* Size the editable field to its wrapped value, including a trailing blank line. */}
        <div aria-hidden="true" dir="auto" className={`${sizing} invisible`}>{value}{"\u200b"}</div>
        <textarea
          id={id}
          dir="auto"
          rows={1}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          value={value}
          disabled={disabled}
          required
          onChange={(event) => onChange(event.target.value)}
          onPaste={onPaste}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className={`${sizing} resize-none bg-(--ante-surface) text-gray-900 focus:ring-2 focus:outline-none ${error ? "border-red-700 focus:ring-red-700/20" : "border-(--ante-field-border) focus:border-gray-950 focus:ring-gray-950/10"}`}
        />
      </div>
      {error ? <p id={errorId} role="alert" className="mt-1 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
