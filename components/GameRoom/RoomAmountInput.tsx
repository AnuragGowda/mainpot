"use client";

import type { KeyboardEvent, Ref } from "react";
import Input, { type InputProps } from "@/components/ui/Input";

export function moveAmountCaret(event: KeyboardEvent<HTMLInputElement>) {
  if ((event.key !== "Home" && event.key !== "End") || event.defaultPrevented
    || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey
    || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;

  const field = event.currentTarget;
  if (field.readOnly || field.disabled || field !== document.activeElement) return;

  const atStart = event.key === "Home";
  if (field.selectionStart !== null) {
    const offset = atStart ? 0 : field.value.length;
    field.setSelectionRange(offset, offset);
    event.preventDefault();
    return;
  }

  const selection = field.ownerDocument.getSelection();
  if (field.type !== "number" || !field.value || typeof selection?.modify !== "function"
    || selection.anchorNode?.childNodes[selection.anchorOffset] !== field) return;

  const direction = atStart ? "backward" : "forward";
  selection.modify("move", direction, "lineboundary");
  // Number editors hide their caret offset. A full selection toward the other end confirms it.
  selection.modify("extend", atStart ? "forward" : "backward", "lineboundary");
  const reachedEnd = selection.toString() === field.value;
  selection.modify("move", direction, "lineboundary");
  if (reachedEnd && selection.type === "Caret"
    && selection.anchorNode?.childNodes[selection.anchorOffset] === field) {
    event.preventDefault();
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
