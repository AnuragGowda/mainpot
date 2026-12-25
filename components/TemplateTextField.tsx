import { useId, type ClipboardEventHandler, type KeyboardEventHandler, type Ref } from "react";

export default function TemplateTextField({
  label, value, onChange, maxLength, disabled, fieldRef, placeholder, hideLabel, describedBy, onKeyDown, onPaste,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  disabled?: boolean;
  fieldRef?: Ref<HTMLTextAreaElement>;
  placeholder?: string;
  hideLabel?: boolean;
  describedBy?: string;
  onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>;
  onPaste?: ClipboardEventHandler<HTMLTextAreaElement>;
}) {
  const id = useId();
  const sizing = "col-start-1 row-start-1 min-w-0 w-full min-h-11 wrap-anywhere whitespace-pre-wrap rounded-lg border px-3 py-2 leading-6";

  return (
    <div className="min-w-0">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1.5 block text-sm font-medium text-gray-700"}>{label}</label>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
        {/* Size the editable field to its wrapped value, including a trailing blank line. */}
        <div aria-hidden="true" dir="auto" className={`${sizing} invisible`}>{value || placeholder}{"\u200b"}</div>
        <textarea
          ref={fieldRef}
          id={id}
          dir="auto"
          rows={1}
          aria-describedby={describedBy}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onPaste={onPaste}
          onKeyDown={onKeyDown ?? (maxLength ? (event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          } : undefined)}
          className={`${sizing} resize-none bg-white border-(--ante-field-border) text-gray-900 placeholder:text-(--ante-field-hint) focus:border-gray-950 focus:ring-2 focus:ring-gray-950/10 focus:outline-none`}
        />
      </div>
    </div>
  );
}
