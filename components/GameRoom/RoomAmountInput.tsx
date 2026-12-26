"use client";

import type { KeyboardEvent, Ref } from "react";
import Input, { type InputProps } from "@/components/ui/Input";

export function moveAmountCaret(event: KeyboardEvent<HTMLInputElement>) {
  if ((event.key !== "Home" && event.key !== "End") || event.defaultPrevented
    || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey
    || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;

  const field = event.currentTarget;
  if (field.readOnly || field.disabled || field !== document.activeElement) return;

  event.preventDefault();
  const atStart = event.key === "Home";
  if (field.selectionStart !== null) {
    const offset = atStart ? 0 : field.value.length;
    field.setSelectionRange(offset, offset);
  } else {
    // Number inputs expose their native caret through Selection, with no selection range property.
    window.getSelection()?.modify?.("move", atStart ? "backward" : "forward", "lineboundary");
  }
}

export default function RoomAmountInput({ className, ...props }: Omit<InputProps, "prefix"> & { ref?: Ref<HTMLInputElement> }) {
  return (
    <div className="w-full min-w-0 [&>div>div>span]:left-[8px]! [&>div>p[role=alert]]:wrap-anywhere">
      <Input
        {...props}
        prefix="$"
        className={`pl-[32px]! pr-[12px]! tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${className ?? ""}`}
      />
    </div>
  );
}
