"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { createPortal } from "react-dom";
import Button from "@/components/ui/Button";
import type { ButtonSize, ButtonVariant } from "@/components/ui/Button";
import styles from "./ConfirmButton.module.css";

export interface ConfirmButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  /** Called after the user confirms the action in the dialog. */
  onConfirm: () => void;
  /** Capture the values the user will review when the dialog opens. */
  onOpen?: () => void;
  /** Dialog heading that names the decision. */
  confirmationTitle: ReactNode;
  confirmationTitleClassName?: string;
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

/**
 * Keeps the trigger stable in its original layout, then asks for confirmation
 * in a bottom sheet on small screens and a centered alert dialog on larger ones.
 */
export default function ConfirmButton({
  onConfirm,
  onOpen,
  confirmationTitle,
  confirmationTitleClassName,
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const dialogId = useId();

  useEffect(() => {
    if (!confirming) return;

    const previousOverflow = document.body.style.overflow;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const triggerElement = triggerRef.current;
    const focusFrame = window.requestAnimationFrame(() => {
      const panel = dialogRef.current;
      if (panel && panel.scrollHeight > panel.clientHeight) {
        headingRef.current?.focus({ preventScroll: true });
      } else {
        cancelButtonRef.current?.focus();
      }
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !loading) {
        event.preventDefault();
        setConfirming(false);
        return;
      }

      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (document.activeElement === headingRef.current) {
        event.preventDefault();
        cancelButtonRef.current?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      window.requestAnimationFrame(() => {
        if (triggerElement?.isConnected) {
          triggerElement.focus();
        } else if (previouslyFocused?.isConnected) {
          previouslyFocused.focus();
        }
      });
    };
  }, [confirming, loading]);

  function cancel() {
    if (!loading) setConfirming(false);
  }

  function handleConfirm() {
    if (loading || confirmDisabled) return;
    setConfirming(false);
    onConfirm();
  }

  const dialog = confirming
    ? createPortal(
        <div
          role="presentation"
          className={`${styles.overlay} fixed inset-0 z-[70] flex items-end justify-center bg-gray-950/45 backdrop-blur-sm sm:items-center sm:p-4`}
          onMouseDown={(event) => {
            if (event.currentTarget === event.target) cancel();
          }}
        >
          <div
            ref={dialogRef}
            id={dialogId}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            className={`${styles.panel} ${confirmationTitleClassName ? "@container/confirm-panel" : ""} max-h-dvh w-full min-w-0 overflow-y-auto overscroll-contain rounded-t-2xl border border-(--ante-border) bg-(--ante-surface) p-[clamp(16px,4vw,24px)] pb-[calc(clamp(16px,4vw,24px)+env(safe-area-inset-bottom))] shadow-2xl focus:outline-none sm:max-h-[calc(100dvh-2rem)] sm:max-w-md sm:rounded-2xl`}
          >
            <h2
              id={titleId}
              ref={headingRef}
              tabIndex={-1}
              className={`wrap-anywhere text-xl font-semibold tracking-tight text-gray-950 ${confirmationTitleClassName ?? ""}`}
            >
              {confirmationTitle}
            </h2>
            <div
              id={descriptionId}
              className="mt-2 wrap-anywhere text-sm leading-6 text-gray-600"
            >
              {confirmationDescription}
            </div>
            <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
              <Button
                variant={confirmVariant}
                size="md"
                disabled={loading || confirmDisabled}
                onClick={handleConfirm}
                className="h-auto min-h-[44px] min-w-0 wrap-anywhere py-2 sm:order-2"
              >
                {confirmLabel}
              </Button>
              <Button
                ref={cancelButtonRef}
                variant="secondary"
                size="md"
                disabled={loading}
                onClick={cancel}
                className="h-auto min-h-[44px] min-w-0 wrap-anywhere py-2 sm:order-1"
              >
                {cancelLabel}
              </Button>
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <Button
        ref={triggerRef}
        variant={variant}
        size={size}
        loading={loading}
        onClick={() => {
          onOpen?.();
          setConfirming(true);
        }}
        className={className}
        aria-haspopup="dialog"
        aria-expanded={confirming}
        aria-controls={confirming ? dialogId : undefined}
        {...rest}
      >
        {children}
      </Button>
      {dialog}
    </>
  );
}
