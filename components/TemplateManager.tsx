"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { deleteGameTemplate, updateGameTemplate, type GameTemplate } from "@/lib/account-data";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { TEMPLATE_NAME_MAX_LENGTH, validateHumanName } from "@/lib/name-validation";
import ConfirmButton from "@/components/GameRoom/ConfirmButton";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import TemplateRosterFields, { templateRosterNames } from "@/components/TemplateRosterFields";
import TemplateTextField from "@/components/TemplateTextField";
import { focusEntryField } from "@/components/focus-entry-field";

export default function TemplateManager({ templates, onChanged, open, onOpenChange }: {
  templates: GameTemplate[];
  onChanged: (templates: GameTemplate[]) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", gameName: "", buyIn: "", roster: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; gameName?: string; buyIn?: string }>({});
  const nameField = useRef<HTMLTextAreaElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (editing !== null) focusEntryField(nameField.current);
  }, [editing]);

  useLayoutEffect(() => {
    if (editing !== null || busy) return;
    editTrigger.current?.focus();
    editTrigger.current = null;
  }, [editing, busy]);

  function finishEditing() {
    setEditing(null);
    setError("");
  }

  return (
    <details
      className="peer/templates open:rounded-lg open:border open:border-(--ante-border) open:bg-(--ante-surface) open:px-[16px] open:pb-4"
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
    >
      <summary className="app-touch-row flex cursor-pointer list-none items-center gap-2 rounded-sm py-2 text-sm font-medium text-gray-800 [&::-webkit-details-marker]:hidden">
        {open ? <ChevronLeft className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
        <span>{open ? "Back to game setup" : "Manage saved templates"}</span>
      </summary>
      <ul hidden={editing !== null} className="space-y-3">
        {templates.map((template) => (
          <li key={template.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-gray-100 pt-3">
            <bdi className="min-w-0 wrap-anywhere text-sm font-semibold text-gray-950">{template.name}</bdi>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="min-h-11"
                disabled={busy}
                onClick={(event) => {
                  editTrigger.current = event.currentTarget;
                  setEditing(template.id);
                  setError("");
                  setFieldErrors({});
                  setDraft({ name: template.name, gameName: template.game_name, buyIn: String(template.buy_in_amount), roster: template.preferred_roster.join("\n") });
                }}
              >Edit</Button>
              <ConfirmButton
                size="sm"
                variant="ghost"
                className="min-h-11"
                loading={busy}
                confirmationTitle={`Remove ${template.name}?`}
                confirmationDescription="Existing games stay saved. Only this reusable setup is removed."
                confirmLabel="Remove template"
                onConfirm={async () => {
                  setBusy(true);
                  setError("");
                  try {
                    await deleteGameTemplate(template.id);
                    onChanged(templates.filter((item) => item.id !== template.id));
                  } catch (cause) {
                    setError(cause instanceof Error ? cause.message : "Could not remove template.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >Remove</ConfirmButton>
            </div>
          </li>
        ))}
      </ul>
      {editing !== null ? (
        <form
          aria-labelledby="edit-template-heading"
          noValidate
          className="space-y-3 border-t border-gray-100 pt-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const invalid = {
              name: validateHumanName(draft.name, { label: "Template name", maxLength: TEMPLATE_NAME_MAX_LENGTH }) ?? undefined,
              gameName: validateHumanName(draft.gameName, { label: "Saved game name", maxLength: TEMPLATE_NAME_MAX_LENGTH }) ?? undefined,
              buyIn: draft.buyIn.trim() ? validateCurrencyAmount(draft.buyIn, { allowZero: false }) ?? undefined : "Enter the saved buy-in.",
            };
            setFieldErrors(invalid);
            setError("");
            const field = invalid.name ? "template-edit-name" : invalid.gameName ? "template-edit-game-name" : invalid.buyIn ? "template-edit-buy-in" : null;
            if (field) {
              focusEntryField(document.getElementById(field));
              return;
            }
            setBusy(true);
            try {
              const saved = await updateGameTemplate(editing, {
                name: draft.name,
                gameName: draft.gameName,
                buyInAmount: Number(draft.buyIn),
                preferredRoster: templateRosterNames(draft.roster),
              });
              onChanged(templates.map((item) => item.id === saved.id ? saved : item));
              finishEditing();
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "Could not save template.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2 id="edit-template-heading" className="text-lg font-semibold text-gray-950">Edit template</h2>
          <TemplateTextField id="template-edit-name" required error={fieldErrors.name} fieldRef={nameField} label="Template name" value={draft.name} maxLength={TEMPLATE_NAME_MAX_LENGTH} disabled={busy} onChange={(name) => { setDraft({ ...draft, name }); setFieldErrors({ ...fieldErrors, name: undefined }); }} />
          <TemplateTextField id="template-edit-game-name" required error={fieldErrors.gameName} label="Saved game name" value={draft.gameName} maxLength={TEMPLATE_NAME_MAX_LENGTH} disabled={busy} onChange={(gameName) => { setDraft({ ...draft, gameName }); setFieldErrors({ ...fieldErrors, gameName: undefined }); }} />
          <Input id="template-edit-buy-in" required error={fieldErrors.buyIn} label="Saved buy-in" value={draft.buyIn} inputMode="decimal" prefix="$" disabled={busy} onChange={(event) => { setDraft({ ...draft, buyIn: event.target.value }); setFieldErrors({ ...fieldErrors, buyIn: undefined }); }} />
          <TemplateRosterFields value={draft.roster} disabled={busy} onChange={(roster) => setDraft({ ...draft, roster })} />
          {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="h-auto! min-h-11 px-[16px]! py-2" loading={busy}>Save</Button>
            <Button variant="secondary" className="h-auto! min-h-11 px-[16px]! py-2" disabled={busy} onClick={finishEditing}>Cancel</Button>
          </div>
        </form>
      ) : error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p> : null}
    </details>
  );
}
