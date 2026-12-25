"use client";

import { useId, useLayoutEffect, useRef } from "react";
import TemplateTextField from "@/components/TemplateTextField";

export function templateRosterNames(value: string) {
  return value.split("\n").map((name) => name.trim()).filter(Boolean);
}

export default function TemplateRosterFields({ value, onChange, disabled }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const hintId = useId();
  const fields = useRef<(HTMLTextAreaElement | null)[]>([]);
  const nextFocus = useRef<{ row: number; offset: number } | null>(null);
  const names = value.split("\n");

  useLayoutEffect(() => {
    const target = nextFocus.current;
    if (!target) return;
    nextFocus.current = null;
    const field = fields.current[target.row];
    field?.focus();
    field?.setSelectionRange(target.offset, target.offset);
  }, [value]);

  function replaceSelection(field: HTMLTextAreaElement, index: number, text: string) {
    const before = field.value.slice(0, field.selectionStart);
    const after = field.value.slice(field.selectionEnd);
    const lines = text.split("\n");
    const updated = [...names];
    updated.splice(index, 1, `${before}${text}${after}`);
    nextFocus.current = { row: index + lines.length - 1, offset: (lines.at(-1) ?? "").length };
    onChange(updated.join("\n"));
  }

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium text-gray-700">Preferred roster</legend>
      <p id={hintId} className="text-sm text-gray-600">Press Enter for a new player, or paste one name per line.</p>
      {names.map((name, index) => (
        <TemplateTextField
          key={index}
          label={`Roster player ${index + 1}`}
          hideLabel
          describedBy={hintId}
          value={name}
          disabled={disabled}
          fieldRef={(field) => { fields.current[index] = field; }}
          onChange={(next) => {
            const updated = [...names];
            updated[index] = next;
            if (next.includes("\n")) {
              const caret = fields.current[index]?.selectionStart ?? next.length;
              const beforeCaret = next.slice(0, caret).split("\n");
              nextFocus.current = { row: index + beforeCaret.length - 1, offset: (beforeCaret.at(-1) ?? "").length };
            }
            onChange(updated.join("\n"));
          }}
          onPaste={(event) => {
            const text = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
            if (!text.includes("\n")) return;
            event.preventDefault();
            replaceSelection(event.currentTarget, index, text);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            const field = event.currentTarget;
            if (event.key === "Enter") {
              event.preventDefault();
              replaceSelection(field, index, "\n");
            } else if (event.key === "Backspace" && index > 0 && field.selectionEnd === 0) {
              event.preventDefault();
              const updated = [...names];
              updated.splice(index - 1, 2, names[index - 1] + name);
              nextFocus.current = { row: index - 1, offset: names[index - 1].length };
              onChange(updated.join("\n"));
            } else if (event.key === "Delete" && index < names.length - 1 && field.selectionStart === name.length) {
              event.preventDefault();
              const updated = [...names];
              updated.splice(index, 2, name + names[index + 1]);
              nextFocus.current = { row: index, offset: name.length };
              onChange(updated.join("\n"));
            }
          }}
        />
      ))}
    </fieldset>
  );
}
