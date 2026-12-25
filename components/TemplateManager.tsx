"use client";

import { useRef, useState } from "react";
import { deleteGameTemplate, updateGameTemplate, type GameTemplate } from "@/lib/account-data";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { TEMPLATE_NAME_MAX_LENGTH, validateHumanName } from "@/lib/name-validation";
import ConfirmButton from "@/components/GameRoom/ConfirmButton";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";

export default function TemplateManager({ templates, onChanged }: { templates: GameTemplate[]; onChanged: (templates: GameTemplate[]) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", gameName: "", buyIn: "", roster: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const nameField = useRef<HTMLInputElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);

  function finishEditing() {
    setEditing(null);
    setError("");
    requestAnimationFrame(() => editTrigger.current?.focus());
  }

  if (!templates.length) return null;
  return <details className="peer/templates rounded-lg border border-gray-200 bg-white px-4 open:pb-4">
    <summary className="app-touch-row cursor-pointer rounded-sm py-2 text-sm font-medium text-gray-800">Manage saved templates</summary>
    <ul className="space-y-3">
      {templates.map((template) => <li key={template.id} className="border-t border-gray-100 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><bdi className="min-w-0 text-sm font-semibold text-gray-950 [overflow-wrap:anywhere]">{template.name}</bdi><div className={editing === template.id ? "hidden" : "flex flex-wrap gap-2"}>
          <Button size="sm" variant="secondary" className="min-h-11" disabled={busy || Boolean(editing)} onClick={(event) => {
            editTrigger.current = event.currentTarget;
            setEditing(template.id);
            setError("");
            setDraft({ name: template.name, gameName: template.game_name, buyIn: String(template.buy_in_amount), roster: template.preferred_roster.join(", ") });
            requestAnimationFrame(() => {
              const field = nameField.current;
              field?.focus();
              field?.setSelectionRange(0, 0);
            });
          }}>Edit</Button>
          <ConfirmButton size="sm" variant="ghost" className="min-h-11" disabled={Boolean(editing)} loading={busy} confirmationTitle={`Remove ${template.name}?`} confirmationDescription="Existing games stay saved. Only this reusable setup is removed." confirmLabel="Remove template" onConfirm={async () => {
            setBusy(true); setError("");
            try { await deleteGameTemplate(template.id); onChanged(templates.filter((item) => item.id !== template.id)); }
            catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove template."); }
            finally { setBusy(false); }
          }}>Remove</ConfirmButton>
        </div></div>
        {editing === template.id ? <form className="mt-3 space-y-3" onSubmit={async (event) => {
          event.preventDefault();
          const validation =
            validateHumanName(draft.name, { label: "Template name", maxLength: TEMPLATE_NAME_MAX_LENGTH }) ||
            validateHumanName(draft.gameName, { label: "Saved game name", maxLength: TEMPLATE_NAME_MAX_LENGTH }) ||
            validateCurrencyAmount(draft.buyIn, { allowZero: false });
          if (validation) { setError(validation); return; }
          setBusy(true); setError("");
          try { const saved = await updateGameTemplate(template.id, { name: draft.name, gameName: draft.gameName, buyInAmount: Number(draft.buyIn), preferredRoster: draft.roster.split(",") }); onChanged(templates.map((item) => item.id === saved.id ? saved : item)); finishEditing(); }
          catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save template."); }
          finally { setBusy(false); }
        }}>
          <Input ref={nameField} label="Template name" value={draft.name} maxLength={TEMPLATE_NAME_MAX_LENGTH} disabled={busy} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          <Input label="Saved game name" value={draft.gameName} maxLength={TEMPLATE_NAME_MAX_LENGTH} disabled={busy} onChange={(event) => setDraft({ ...draft, gameName: event.target.value })} />
          <Input label="Saved buy-in" value={draft.buyIn} inputMode="decimal" prefix="$" disabled={busy} onChange={(event) => setDraft({ ...draft, buyIn: event.target.value })} />
          <Input label="Preferred roster" value={draft.roster} disabled={busy} onChange={(event) => setDraft({ ...draft, roster: event.target.value })} />
          <div className="flex flex-wrap gap-2"><Button type="submit" loading={busy}>Save template</Button><Button variant="secondary" disabled={busy} onClick={finishEditing}>Cancel</Button></div>
        </form> : null}
      </li>)}
    </ul>
    {error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p> : null}
  </details>;
}
