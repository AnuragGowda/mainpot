"use client";

import { Printer } from "lucide-react";
import { useMemo, useState } from "react";
import Button from "@/components/ui/Button";
import { formatChipCount, formatValue, type GameFormat } from "@/lib/poker-night-planner";
import { BlindInputs, BlindTable, blindExample, formatDuration, planBlinds } from "./blind-schedule";
import { ChipInputs, ChipTable, chipExample, planChips } from "./chip-distribution";
import { HostGuide, HostSheet } from "./host-guide";

const panel = "min-w-0 rounded-xl border border-(--ante-border) bg-(--ante-surface) p-4 sm:p-6";
const sectionHeading = "text-2xl font-semibold tracking-tight sm:text-3xl";
const sectionLink = "inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-gray-700 underline decoration-gray-400 underline-offset-4 hover:text-gray-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950";

export default function Planner() {
  const [format, setFormat] = useState<GameFormat>("cash");
  const [drafts, setDrafts] = useState(() => ({ cash: chipExample("cash"), tournament: chipExample("tournament") }));
  const [blindDraft, setBlindDraft] = useState(blindExample);
  const draft = drafts[format];
  const chips = useMemo(() => planChips(draft, format), [draft, format]);
  const blinds = useMemo(() => planBlinds(blindDraft), [blindDraft]);
  const cash = format === "cash";
  const canPrint = !!chips.distribution && (cash || !!blinds.schedule);

  return (
    <>
      <div className="mx-auto grid w-full max-w-6xl gap-9 px-4 pb-12 sm:gap-12 sm:px-6 sm:pb-16 print:hidden">
        <header className="border-b border-(--ante-border) pt-7 pb-3 sm:pt-10">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
            <div>
              <h1 className="text-3xl leading-[1.08] font-semibold tracking-tight min-[380px]:text-4xl sm:text-5xl">Poker night planner</h1>
              <p className="mt-3 max-w-xl text-base leading-7 text-gray-600">Split your chips into equal starting stacks, plan tournament blinds, and print a host sheet for the table.</p>
            </div>
            <div>
              <Button variant="secondary" leftIcon={<Printer aria-hidden="true" className="size-4" />} disabled={!canPrint} aria-describedby={!canPrint ? "planner-print-error" : undefined} onClick={() => window.print()}>
                Print host sheet
              </Button>
              {!canPrint && <p id="planner-print-error" className="mt-1 text-sm text-gray-600">Complete the selected plan to print.</p>}
            </div>
          </div>
          <nav aria-label="On this page" className="mt-2 flex flex-wrap gap-x-5 sm:mt-4 sm:gap-x-6">
            <a href="#chip-distribution" className={sectionLink}>Chip stacks</a>
            <a href="#tournament-blinds" className={sectionLink}>Blind schedule</a>
            <a href="#host-guide" className={sectionLink}>Host guide</a>
          </nav>
        </header>

        <section id="chip-distribution" aria-labelledby="chip-distribution-title">
          <h2 id="chip-distribution-title" className={sectionHeading}>Poker chip distribution</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-600">Enter what’s in your chip case. Every player gets the same mix, and unused chips stay in the bank.</p>
          <div className="mt-4 grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
            <div className={panel}>
              <ChipInputs draft={draft} format={format} plan={chips} onFormat={setFormat} onChange={(next) => setDrafts((previous) => ({ ...previous, [format]: next }))} />
            </div>
            <section className={panel} aria-labelledby="stack-result-title">
              <h3 id="stack-result-title" className="font-semibold">Starting stack split</h3>
              <p role="status" className="mt-2 text-sm text-gray-600">
                {chips.distribution ? `${chips.players} equal stacks · ${formatChipCount(chips.distribution.each)} each` : chips.message}
              </p>
              {chips.distribution && (
                <>
                  <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
                    {formatValue(chips.stack, format)} <span className="text-sm font-medium tracking-normal text-gray-600">{cash ? "per player" : "points per player"}</span>
                  </p>
                  <div className="mt-4"><ChipTable distribution={chips.distribution} format={format} /></div>
                  <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-(--ante-border) pt-3 text-sm">
                    <div><dt className="text-gray-600">Value dealt</dt><dd className="font-semibold wrap-anywhere tabular-nums">{formatValue(chips.distribution.dealtValue, format)}{cash ? "" : " pts"}</dd></div>
                    <div><dt className="text-gray-600">Value left</dt><dd className="font-semibold wrap-anywhere tabular-nums">{formatValue(chips.distribution.remainingValue, format)}{cash ? "" : " pts"}</dd></div>
                  </dl>
                </>
              )}
            </section>
          </div>
        </section>

        <section id="tournament-blinds" aria-labelledby="tournament-blinds-title" className="border-t border-(--ante-border) pt-8 sm:pt-10">
          <h2 id="tournament-blinds-title" className={sectionHeading}>Tournament blind schedule</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-600">Use this schedule with your own tournament timer. Mainpot’s game rooms track cash games only.</p>
          <div className="mt-4 grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
            <div className={panel}>
              <BlindInputs draft={blindDraft} plan={blinds} onChange={setBlindDraft} />
            </div>
            <section className={panel} aria-labelledby="blind-result-title">
              <h3 id="blind-result-title" className="font-semibold">Level-by-level plan</h3>
              <p role="status" className="mt-2 text-sm text-gray-600">
                {blinds.schedule ? `${blinds.settings.levels} levels · ${formatDuration(blinds.schedule.playingMinutes)} of play · ${formatDuration(blinds.schedule.totalMinutes)} total` : blinds.message}
              </p>
              {blinds.schedule && (
                <>
                  <p className="mt-1 text-sm text-gray-600">Start times are elapsed from the first hand.</p>
                  <div className="mt-3"><BlindTable schedule={blinds.schedule} /></div>
                </>
              )}
            </section>
          </div>
        </section>

        <HostGuide />
      </div>
      <HostSheet chips={chips} blinds={blinds} format={format} />
    </>
  );
}
