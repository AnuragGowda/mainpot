"use client";

import type { Ref } from "react";
import Input, { type InputProps } from "@/components/ui/Input";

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
