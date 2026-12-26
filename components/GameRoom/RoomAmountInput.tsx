"use client";

import { useEffect, useRef, type Ref } from "react";
import Input, { type InputProps } from "@/components/ui/Input";

export default function RoomAmountInput({ className, ...props }: Omit<InputProps, "prefix"> & { ref?: Ref<HTMLInputElement> }) {
  const wrapper = useRef<HTMLDivElement>(null);
  const { autoFocus, error } = props;

  useEffect(() => {
    if (!autoFocus || !error) return;
    const fieldGroup = wrapper.current;
    const panel = fieldGroup?.closest("#rebuy-panel");
    // Rebuy checks its inline amount before recording. Reveal the same error on activation.
    const submit = panel?.querySelector('button[aria-label="Request rebuy"], button[aria-label="Add rebuy"]');
    if (!submit || !fieldGroup) return;

    function revealError() {
      fieldGroup?.querySelector("input")?.focus({ preventScroll: true });
      fieldGroup?.scrollIntoView({ block: "center", behavior: "instant" });
    }

    submit.addEventListener("click", revealError);
    return () => submit.removeEventListener("click", revealError);
  }, [autoFocus, error]);

  return (
    <div ref={wrapper} className="w-full min-w-0 [&>div>div>span]:left-[8px]! [&>div>p[role=alert]]:wrap-anywhere">
      <Input
        {...props}
        prefix="$"
        className={`pl-[32px]! pr-[12px]! tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${className ?? ""}`}
      />
    </div>
  );
}
