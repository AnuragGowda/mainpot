"use client";

import { ChevronDown, Printer } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { formatChipCount, formatValue, type GameFormat } from "@/lib/poker-night-planner";
import { BlindInputs, BlindTable, blindExample, formatDuration, planBlinds } from "./blind-schedule";
import { ChipInputs, ChipTable, chipExample, planChips } from "./chip-distribution";
import { HostGuide, HostSheet } from "./host-guide";

const panel = "min-w-0 rounded-xl border border-(--ante-border) bg-(--ante-surface) p-4 sm:p-6";
const sectionHeading = "text-2xl font-semibold tracking-tight wrap-anywhere sm:text-3xl";
const sectionLink = "inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-gray-700 underline decoration-gray-400 underline-offset-4 hover:text-gray-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950";

export default function Planner() {
  const [format, setFormat] = useState<GameFormat>("cash");
  const [drafts, setDrafts] = useState(() => ({ cash: chipExample("cash"), tournament: chipExample("tournament") }));
  const [blindDraft, setBlindDraft] = useState(blindExample);
  const blindDisclosure = useRef<HTMLDetailsElement>(null);

  function openBlindSchedule() {
    if (blindDisclosure.current) blindDisclosure.current.open = true;
  }

  useEffect(() => {
    const openFromHash = () => {
      if (window.location.hash === "#tournament-blinds") openBlindSchedule();
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);
  const draft = drafts[format];
  const chips = useMemo(() => planChips(draft, format), [draft, format]);
  const blindInventory = useMemo(() => chips.distribution?.rows.map(({ value, quantity }) => ({ value, quantity })) ?? [], [chips.distribution]);
  const blinds = useMemo(() => planBlinds(blindDraft, format === "tournament" ? blindInventory : undefined), [blindDraft, blindInventory, format]);
  const cash = format === "cash";
  const canPrint = !!chips.distribution && (cash || !!blinds.schedule);

  return (
    <>
      <div className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 px-4 pb-12 sm:gap-10 sm:px-6 sm:pb-16 print:hidden">
        <header className="border-b border-(--ante-border) pt-6 pb-2 sm:pt-10">
          <h1 className="text-3xl leading-[1.08] font-semibold tracking-tight wrap-anywhere sm:text-5xl">Poker night planner</h1>
          <p className="mt-2 max-w-xl text-base leading-7 text-gray-600">Split your chips into equal starting stacks and plan tournament blinds.</p>
          <nav aria-label="On this page" className="mt-1 flex flex-wrap gap-x-4 sm:mt-3 sm:gap-x-6">
            <a href="#chip-distribution" className={sectionLink}>Chip stacks</a>
            <a href="#tournament-blinds" className={sectionLink} onClick={openBlindSchedule}>Blind schedule</a>
            <a href="#host-guide" className={sectionLink}>Host guide</a>
          </nav>
        </header>

        <section id="chip-distribution" aria-labelledby="chip-distribution-title">
          <h2 id="chip-distribution-title" className={sectionHeading}>Starting chip stacks</h2>
          <div className="mt-3 grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
            <div className={panel}>
              <ChipInputs
                draft={draft}
                format={format}
                plan={chips}
                onFormat={setFormat}
                onChange={(next) => setDrafts((previous) => ({ ...previous, [format]: next }))}
                summary={
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-(--ante-border) bg-(--ante-canvas) p-3">
                    <div className="min-w-0 flex-1 basis-40">
                      <p role="status" className="font-semibold wrap-anywhere tabular-nums">
                        {chips.distribution
                          ? `${chips.players} stacks · ${formatValue(chips.stack, format)}${cash ? "" : " points"} each`
                          : chips.message}
                      </p>
                      <p id="planner-print-note" className="mt-1 text-sm leading-5 text-gray-600">
                        {canPrint ? cash ? "Stacks and host checklist." : "Stacks, blinds and host checklist."
                          : !cash && chips.distribution && blinds.message
                            ? <>{blinds.message} <a className="font-medium underline" href="#tournament-blinds">Correct the blind schedule.</a></>
                            : "Complete the selected plan to print."}
                      </p>
                    </div>
                    <Button variant="secondary" className="h-auto min-h-11 max-w-full py-2 text-left" leftIcon={<Printer aria-hidden="true" className="size-4 shrink-0" />} disabled={!canPrint} aria-describedby="planner-print-note" onClick={() => window.print()}>
                      Print host sheet
                    </Button>
                  </div>
                }
              />
            </div>
            {chips.distribution && (
              <section className={panel} aria-labelledby="stack-result-title">
                <h3 id="stack-result-title" className="font-semibold">Starting stack split</h3>
                <p className="mt-2 text-sm text-gray-600">{chips.players} equal stacks · {formatChipCount(chips.distribution.each)} each</p>
                <div className="mt-4"><ChipTable distribution={chips.distribution} format={format} /></div>
                <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-t border-(--ante-border) pt-3 text-sm">
                  <div className="min-w-0 flex-auto"><dt className="text-gray-600">Value dealt</dt><dd className="font-semibold wrap-anywhere tabular-nums">{formatValue(chips.distribution.dealtValue, format)}{cash ? "" : " pts"}</dd></div>
                  <div className="min-w-0 flex-auto"><dt className="text-gray-600">Value left</dt><dd className="font-semibold wrap-anywhere tabular-nums">{formatValue(chips.distribution.remainingValue, format)}{cash ? "" : " pts"}</dd></div>
                </dl>
              </section>
            )}
          </div>
        </section>

        <details id="tournament-blinds" key={format} ref={blindDisclosure} open={!cash} className="group border-t border-(--ante-border) pt-5 sm:pt-7">
          <summary className="app-touch-row flex cursor-pointer list-none items-center justify-between gap-3 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950 [&::-webkit-details-marker]:hidden">
            <h2 className={sectionHeading}>Tournament blind schedule</h2>
            <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-gray-700 group-open:rotate-180" />
          </summary>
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
        </details>

        <HostGuide />
      </div>
      <HostSheet chips={chips} blinds={blinds} format={format} />
    </>
  );
}
