import Input from "@/components/ui/Input";
import {
  blindFields, generateBlinds, MAX_BLIND, number, readWhole, type BlindSchedule, type BlindSettings,
} from "@/lib/poker-night-planner";
import styles from "./planner.module.css";

type BlindField = keyof BlindSettings;
export type BlindDraft = Record<BlindField, string>;
const fields = Object.keys(blindFields) as BlindField[];

export function blindExample() {
  return Object.fromEntries(fields.map((field) => [field, blindFields[field].initial])) as BlindDraft;
}

export function planBlinds(draft: BlindDraft) {
  const readings = fields.map((field) => {
    const { min, max } = blindFields[field];
    return [field, readWhole(draft[field], min, max)] as const;
  });
  const errors: Partial<Record<BlindField, string>> = {};
  for (const [field, value] of readings) {
    if (value !== null) continue;
    const { min, max } = blindFields[field];
    errors[field] = `Enter ${number.format(min)} to ${number.format(max)} as a whole number.`;
  }
  if (Object.keys(errors).length) return { errors, message: "Correct the highlighted fields to build the schedule." };

  const settings = Object.fromEntries(readings) as BlindSettings;
  if (settings.openingSmall % settings.chipStep !== 0) {
    errors.chipStep = "The opening small blind must be a multiple of this increment.";
    return { errors, message: "Adjust the opening small blind or chip increment." };
  }
  const schedule = generateBlinds(settings);
  if (!schedule) return { errors, message: `Big blinds exceed ${number.format(MAX_BLIND)} points. Lower the opening blind or target percentage, or use fewer levels.` };
  return { errors, schedule, settings };
}

const hints: Partial<Record<BlindField, string>> = {
  chipStep: "Use a chip value you can make at the table.",
  breakMinutes: "Enter 0 for no breaks.",
};

export function BlindInputs({ draft, plan, onChange }: {
  draft: BlindDraft;
  plan: ReturnType<typeof planBlinds>;
  onChange: (draft: BlindDraft) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-3 font-semibold">Schedule settings</legend>
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-4">
        {fields.map((field) => (
          <Input key={field} label={blindFields[field].label} value={draft[field]} inputMode="numeric" maxLength={12} hint={hints[field]} error={plan.errors[field]} onChange={(event) => onChange({ ...draft, [field]: event.target.value })} />
        ))}
      </div>
      <p className="mt-5 border-t border-(--ante-border) pt-4 text-sm leading-6 text-gray-600">
        The big blind is twice the small blind. Increases round to your chip increment and rise by at least one increment each level. Early jumps can exceed the target. The plan assumes no antes and doesn’t predict a finish time.
      </p>
    </fieldset>
  );
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

function formatClock(minutes: number) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export function BlindTable({ schedule }: { schedule: BlindSchedule }) {
  return (
    <table className={styles.table}>
      <caption className="sr-only">Tournament blinds in points and time elapsed from the first hand</caption>
      <thead>
        <tr><th scope="col">Level</th><th scope="col">Start</th><th scope="col">Small blind</th><th scope="col">Big blind</th></tr>
      </thead>
      <tbody>
        {schedule.rows.map((row) => row.kind === "level" ? (
          <tr key={row.start}>
            <th scope="row">{row.level}</th><td>{formatClock(row.start)}</td><td>{number.format(row.small)}</td><td>{number.format(row.big)}</td>
          </tr>
        ) : (
          <tr key={row.start} className={styles.breakRow}>
            <th scope="row">Break</th><td>{formatClock(row.start)}</td><td colSpan={2}>{formatDuration(row.minutes)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
