"use client";

import { useId, useState } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import Button from "@/components/ui/Button";
import type { ButtonSize, ButtonVariant } from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";

export interface ConfirmButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  /** Called after the user confirms the action in the dialog. */
  onConfirm: () => void;
  /** Capture the values the user will review when the dialog opens. */
  onOpen?: () => void;
  /** Dialog heading that names the decision. */
  confirmationTitle: string;
  /** Short explanation of what will happen after confirmation. */
  confirmationDescription: ReactNode;
  /** Final action label in the dialog. */
  confirmLabel?: string;
  /** Prevent confirmation while required choices inside the dialog are incomplete. */
  confirmDisabled?: boolean;
  /** Text for the dismissive action. */
  cancelLabel?: string;
  variant?: ButtonVariant;
  /** Visual treatment for the final action inside the dialog. */
  confirmVariant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}

/** Keeps the trigger stable in its original layout, then asks for confirmation in a bottom sheet. */
export default function ConfirmButton({
  onConfirm,
  onOpen,
  confirmationTitle,
  confirmationDescription,
  confirmLabel = "Confirm",
  confirmDisabled = false,
  cancelLabel = "Cancel",
  variant = "danger",
  confirmVariant = "danger",
  size = "md",
  loading = false,
  children,
  className,
  ...rest
}: ConfirmButtonProps) {
  const [confirming, setConfirming] = useState(false);
  const descriptionId = useId();

  function cancel() {
    if (!loading) setConfirming(false);
  }

  function handleConfirm() {
    if (loading || confirmDisabled) return;
    setConfirming(false);
    onConfirm();
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        loading={loading}
        onClick={() => {
          onOpen?.();
          setConfirming(true);
        }}
        className={className}
        aria-haspopup="dialog"
        {...rest}
      >
        {children}
      </Button>
      {confirming ? (
        <Sheet title={confirmationTitle} describedBy={descriptionId} busy={loading} onClose={cancel}>
          <div id={descriptionId} className="mt-1 text-gray-600">{confirmationDescription}</div>
          <Button variant={confirmVariant} fullWidth disabled={loading || confirmDisabled} onClick={handleConfirm} className="mt-4 h-auto! min-h-[54px] py-2">
            {confirmLabel}
          </Button>
          <Button variant="secondary" fullWidth data-autofocus disabled={loading} onClick={cancel} className="mt-2 h-auto! min-h-[44px] py-2">
            {cancelLabel}
          </Button>
        </Sheet>
      ) : null}
    </>
  );
}
