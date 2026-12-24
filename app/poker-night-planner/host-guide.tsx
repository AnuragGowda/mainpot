import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatChipCount, formatValue, number, type GameFormat } from "@/lib/poker-night-planner";
import { BlindTable, formatDuration, type planBlinds } from "./blind-schedule";
import { ChipTable, type planChips } from "./chip-distribution";
import styles from "./planner.module.css";

const checklist = {
  setup: {
    title: "Set the table",
    text: "Confirm seats and start time. Set out cards, a dealer button, and chips sorted by value. Keep spare chips with one banker.",
  },
  cash: {
    title: "Agree on cash-game rules",
    text: "Set the fixed blinds, buy-in, rebuy and cash-out rules. Record every chip purchase and final cash-out. Balance the bank before settling.",
  },
  tournament: {
    title: "Agree on tournament rules",
    text: "Set the entry fee, re-entry cutoff and payouts up front. Assign someone to run the clock and announce blinds and breaks.",
  },
};

export function HostGuide() {
  return (
    <section id="host-guide" aria-labelledby="host-guide-title" className="border-t border-(--ante-border) pt-8 wrap-anywhere sm:pt-10">
      <h2 id="host-guide-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">Home game setup guide</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-600">The host sheet prints your current stack split and checklist. Select Tournament in chip distribution to include the blind schedule.</p>
      <ol className="mt-5 grid gap-4 sm:grid-cols-3 sm:gap-6">
        {Object.values(checklist).map(({ title, text }) => (
          <li key={title} className="border-t border-(--ante-border) pt-3">
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-1 text-sm leading-6 text-gray-600">{text}</p>
          </li>
        ))}
      </ol>
      <div className="mt-6 flex flex-wrap gap-x-5 gap-y-1">
        <Link href="/create" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-gray-950 px-4 text-sm font-medium text-white hover:bg-gray-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950">
          Host a cash game <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
        <Link href="/poker-settlement-calculator" className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-gray-700 underline underline-offset-4 hover:text-gray-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950">
          Poker settlement calculator
        </Link>
      </div>
    </section>
  );
}

export function HostSheet({ chips, blinds, format }: {
  chips: ReturnType<typeof planChips>;
  blinds: ReturnType<typeof planBlinds>;
  format: GameFormat;
}) {
  const cash = format === "cash";
  return (
    <article className={styles.sheet} aria-labelledby="host-sheet-title">
      <header>
        <h1 id="host-sheet-title">Poker night host sheet</h1>
        <p>{cash ? "Cash game" : "Tournament"} · Mainpot</p>
      </header>
      <section>
        <h2>Starting stacks</h2>
        {chips.distribution ? (
          <>
            <p>{chips.players} players · {formatValue(chips.stack, format)}{cash ? "" : " points"} each · {formatChipCount(chips.distribution.each)} per player</p>
            <ChipTable distribution={chips.distribution} format={format} />
            <p>Value dealt {formatValue(chips.distribution.dealtValue, format)} · Reserve {formatValue(chips.distribution.remainingValue, format)}{cash ? "" : " points"}</p>
          </>
        ) : <p>{chips.message}</p>}
      </section>
      {!cash && (
        <section>
          <h2>Tournament blind schedule</h2>
          {blinds.schedule ? (
            <>
              <p>{blinds.settings.levels} levels · {blinds.settings.levelMinutes} min per level · {formatDuration(blinds.schedule.totalMinutes)} on the schedule · No antes</p>
              <p>Start times are elapsed. Blind values are in points, rounded to increments of {number.format(blinds.settings.chipStep)}.</p>
              <BlindTable schedule={blinds.schedule} />
            </>
          ) : <p>{blinds.message}</p>}
        </section>
      )}
      <section>
        <h2>Host checklist</h2>
        <ul>
          {[checklist.setup, checklist[format]].map(({ title, text }) => <li key={title}><strong>{title}.</strong> {text}</li>)}
        </ul>
      </section>
    </article>
  );
}
