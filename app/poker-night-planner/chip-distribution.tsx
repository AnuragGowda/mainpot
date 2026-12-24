import { Plus, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import {
  distributeChips, formatValue, MAX_CHIPS, MAX_DENOMINATIONS, MAX_PLAYERS, MAX_STACK,
  number, readValue, readWhole, type Distribution, type GameFormat,
} from "@/lib/poker-night-planner";
import styles from "./planner.module.css";

export type ChipDraft = { players: string; stack: string; rows: { id: number; value: string; quantity: string }[] };

export function chipExample(format: GameFormat): ChipDraft {
  const values = format === "cash"
    ? [["0.25", "100"], ["1", "100"], ["5", "100"], ["25", "25"]]
    : [["25", "100"], ["100", "100"], ["500", "75"], ["1000", "100"], ["5000", "25"]];
  return {
    players: "8",
    stack: format === "cash" ? "40" : "10000",
    rows: values.map(([value, quantity], id) => ({ id, value, quantity })),
  };
}

const splitErrors = {
  invalid: "Check the player count and chip inventory.",
  value: "The total value of your chip set is too low. Add chips, lower the stack value, or seat fewer players.",
  split: "There isn’t enough usable value to give everyone the same chips. Add more of a usable denomination or lower the stack value.",
  exact: "These denominations and quantities can’t make that exact stack. Try adding smaller chips or adjusting the stack value.",
};

export function planChips(draft: ChipDraft, format: GameFormat) {
  const players = readWhole(draft.players, 2, MAX_PLAYERS);
  const stack = readValue(draft.stack, format);
  const values = draft.rows.map((row) => readValue(row.value, format));
  const quantities = draft.rows.map((row) => readWhole(row.quantity, 0, MAX_CHIPS));
  const valueHint = format === "cash"
    ? `Enter $0.01 to ${formatValue(MAX_STACK, format)} with up to two decimal places.`
    : `Enter a whole number from 1 to ${number.format(MAX_STACK)}.`;
  const errors = {
    players: players === null ? `Enter 2 to ${MAX_PLAYERS} players.` : undefined,
    stack: stack === null ? valueHint : undefined,
    rows: draft.rows.map((_, i) => ({
      value: values[i] === null ? valueHint : values.indexOf(values[i]) !== i ? "Add this count to the first row with this value." : undefined,
      quantity: quantities[i] === null ? `Enter 0 to ${number.format(MAX_CHIPS)} chips.` : undefined,
    })),
  };
  if (players === null || stack === null || errors.rows.some(({ value, quantity }) => value || quantity)) {
    return { errors, message: "Correct the highlighted fields to calculate the split." };
  }

  const result = distributeChips(players, stack, values.map((value, i) => ({ value: value!, quantity: quantities[i]! })));
  if (!result.success) return { errors, message: splitErrors[result.reason] };
  return { errors, distribution: result.distribution, players, stack };
}

export function ChipInputs({ draft, format, plan, summary, onFormat, onChange }: {
  draft: ChipDraft;
  format: GameFormat;
  plan: ReturnType<typeof planChips>;
  summary: ReactNode;
  onFormat: (format: GameFormat) => void;
  onChange: (draft: ChipDraft) => void;
}) {
  const prefix = useId();
  const nextId = useRef(5);
  const pendingFocus = useRef<string | null>(null);
  const { errors } = plan;
  const cash = format === "cash";
  const inputMode = cash ? "decimal" : "numeric";

  useLayoutEffect(() => {
    if (pendingFocus.current) {
      document.getElementById(pendingFocus.current)?.focus();
      pendingFocus.current = null;
    }
  }, [draft]);

  function editRow(id: number, field: "value" | "quantity", text: string) {
    onChange({ ...draft, rows: draft.rows.map((row) => (row.id === id ? { ...row, [field]: text } : row)) });
  }

  function addRow() {
    const id = nextId.current++;
    pendingFocus.current = `${prefix}-value-${id}`;
    onChange({ ...draft, rows: [...draft.rows, { id, value: "", quantity: "0" }] });
  }

  function removeRow(index: number) {
    const rows = draft.rows.filter((_, i) => i !== index);
    pendingFocus.current = rows.length > 1 ? `${prefix}-remove-${rows[Math.min(index, rows.length - 1)].id}` : `${prefix}-add`;
    onChange({ ...draft, rows });
  }

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-gray-700">Game format</legend>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2 text-sm">
          {(["cash", "tournament"] as const).map((option) => (
            <label key={option} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-(--ante-field-border) px-2 has-checked:border-gray-950 has-checked:bg-gray-100 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gray-950 sm:px-3">
              <input className="size-4 shrink-0 accent-gray-950" type="radio" name={`${prefix}-format`} checked={format === option} onChange={() => onFormat(option)} />
              {option === "cash" ? "Cash game" : "Tournament"}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] items-start gap-2 sm:gap-3">
        <Input label="Players" inputMode="numeric" maxLength={12} value={draft.players} onChange={(event) => onChange({ ...draft, players: event.target.value })} error={errors.players} />
        <Input label={cash ? "Buy-in per player" : "Starting stack"} prefix={cash ? "$" : undefined} inputMode={inputMode} maxLength={12} value={draft.stack} onChange={(event) => onChange({ ...draft, stack: event.target.value })} error={errors.stack} />
      </div>
      {summary}
      <fieldset className="min-w-0">
        <legend className="font-semibold">Chip inventory</legend>
        <p className="mt-1 text-sm leading-5 text-gray-600">{cash ? "Use the dollar value of each chip." : "Use points printed on the chips. Entry fees are separate."}</p>
        <div className={`mt-3 ${styles.inventory}`}>
          <div aria-hidden="true" className={`${styles.inventoryHead} mb-1.5 text-sm font-medium text-gray-700`}>
            <span>Chip value</span><span>Available</span>
          </div>
          <div className="space-y-2">
            {draft.rows.map((row, i) => (
              <div key={row.id} className={styles.inventoryRow}>
                <div className="min-w-0">
                  <span aria-hidden="true" className={styles.inventoryLabel}>Chip value</span>
                  <Input id={`${prefix}-value-${row.id}`} className={cash ? styles.cashChipValue : "tabular-nums"} aria-label={`Denomination ${i + 1}`} inputMode={inputMode} prefix={cash ? "$" : undefined} maxLength={12} value={row.value} onChange={(event) => editRow(row.id, "value", event.target.value)} error={errors.rows[i].value} />
                </div>
                <div className="min-w-0">
                  <span aria-hidden="true" className={styles.inventoryLabel}>Available</span>
                  <Input className="tabular-nums" aria-label={`Available chips ${i + 1}`} inputMode="numeric" maxLength={12} value={row.quantity} onChange={(event) => editRow(row.id, "quantity", event.target.value)} error={errors.rows[i].quantity} />
                </div>
                <Button id={`${prefix}-remove-${row.id}`} variant="ghost" className="w-11 justify-self-end !p-0" aria-label={`Remove denomination ${i + 1}`} disabled={draft.rows.length === 1} onClick={() => removeRow(i)}>
                  <X aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2">
          <Button id={`${prefix}-add`} variant="ghost" className="h-auto min-h-11 max-w-full py-2 text-left aria-disabled:cursor-not-allowed aria-disabled:opacity-50" aria-disabled={draft.rows.length >= MAX_DENOMINATIONS} onClick={() => { if (draft.rows.length < MAX_DENOMINATIONS) addRow(); }}>
            <Plus aria-hidden="true" className="size-4 shrink-0" /> <span className="min-w-0 wrap-anywhere">Add denomination</span>
          </Button>
          <Button variant="ghost" className="h-auto min-h-11 py-2" onClick={() => onChange(chipExample(format))}>Reset example</Button>
        </div>
        {draft.rows.length >= MAX_DENOMINATIONS && <p role="status" className="text-sm text-gray-600">Up to {MAX_DENOMINATIONS} denominations.</p>}
      </fieldset>
    </div>
  );
}

export function ChipTable({ distribution, format }: { distribution: Distribution; format: GameFormat }) {
  return (
    <table className={styles.table}>
      <caption className="sr-only">Chip counts by denomination</caption>
      <thead>
        <tr><th scope="col">Chip value</th><th scope="col">Each</th><th scope="col">Dealt</th><th scope="col">Left</th></tr>
      </thead>
      <tbody>
        {distribution.rows.map((row) => (
          <tr key={row.value}><th scope="row">{formatValue(row.value, format)}</th><td>{number.format(row.each)}</td><td>{number.format(row.dealt)}</td><td>{number.format(row.remaining)}</td></tr>
        ))}
      </tbody>
      <tfoot>
        <tr><th scope="row">Total chips</th><td>{number.format(distribution.each)}</td><td>{number.format(distribution.dealt)}</td><td>{number.format(distribution.remaining)}</td></tr>
      </tfoot>
    </table>
  );
}
