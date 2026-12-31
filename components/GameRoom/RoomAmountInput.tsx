"use client";

import type { KeyboardEvent, Ref } from "react";
import Input, { type InputProps } from "@/components/ui/Input";

function preservesNativeKey(event: KeyboardEvent<HTMLInputElement>) {
  return event.defaultPrevented || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey
    || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}

export function moveAmountCaret(event: KeyboardEvent<HTMLInputElement>) {
  if ((event.key !== "Home" && event.key !== "End") || preservesNativeKey(event)) return;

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

export function revealInvalidAmount(field: HTMLInputElement | null) {
  field?.focus({ preventScroll: true });
  // The error renders next, then has to be in view with the field.
  requestAnimationFrame(() => field?.closest("label, div")?.parentElement?.scrollIntoView({ block: "center", behavior: "instant" }));
}

interface RoomAmountInputProps extends Omit<InputProps, "prefix"> {
  ref?: Ref<HTMLInputElement>;
  onStep?: (value: string) => void;
}

export default function RoomAmountInput({ className, onStep, ...props }: RoomAmountInputProps) {
  // Firefox cannot move the caret of a number input via Selection. Use its text editor and keep numeric stepping.
  const textSpinbutton = Boolean(onStep && props.type === "number"
    && typeof window !== "undefined" && /\bFirefox\//.test(window.navigator.userAgent));
  const amount = props.value == null || String(props.value).trim() === "" ? NaN : Number(props.value);
  const min = props.min == null ? undefined : Number(props.min);
  const max = props.max == null ? undefined : Number(props.max);

  function stepAmount(event: KeyboardEvent<HTMLInputElement>) {
    props.onKeyDown?.(event);
    if ((event.key !== "ArrowUp" && event.key !== "ArrowDown") || preservesNativeKey(event)) return;
    const field = event.currentTarget;
    if (field.disabled || field.readOnly || field.step === "any") return;

    const number = field.ownerDocument.createElement("input");
    number.type = "number";
    number.min = field.min;
    number.max = field.max;
    number.step = field.step;
    number.value = field.value;
    if (event.key === "ArrowUp") number.stepUp();
    else number.stepDown();
    event.preventDefault();
    if (number.value !== field.value) onStep?.(number.value);
  }

  return (
    <div className="w-full min-w-0 [&>div>div>span]:left-[8px]! [&>div>p[role=alert]]:wrap-anywhere">
      <Input
        {...props}
        {...(textSpinbutton ? {
          type: "text",
          role: "spinbutton",
          "aria-valuemin": min,
          "aria-valuemax": max,
          "aria-valuenow": Number.isFinite(amount) && amount >= (min ?? -Infinity) && amount <= (max ?? Infinity)
            ? amount : undefined,
          onKeyDown: stepAmount,
        } : {})}
        prefix="$"
        className={`pl-[32px]! pr-[12px]! tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${className ?? ""}`}
      />
    </div>
  );
}
