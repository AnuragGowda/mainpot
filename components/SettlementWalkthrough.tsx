"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import guide from "./calculator-guide.module.css";
import { formatCurrency } from "@/lib/format";
import { examplePayments, settlementExample } from "@/lib/settlement-example";

const stages = [
  {
    id: "buy-ins",
    shortLabel: "Record",
    title: "Every chip purchase creates an entry.",
    description:
      "Count opening buy-ins, rebuys, and add-ons for the players who received the chips. This ledger starts with $300.00 in recorded buy-ins.",
    metricLabel: "Recorded buy-ins",
    metricValue: "$300.00",
    metricNote: "Five opening buy-ins, two rebuys, one recorded add-on",
    rows: settlementExample.map(({ name, recordedBuyIns }) => [name, `${formatCurrency(recordedBuyIns)} in`]),
  },
  {
    id: "cash-outs",
    shortLabel: "Cash out",
    title: "The final stacks total $310.00.",
    description:
      "Buy-ins on the sheet total $300.00. The final chips are worth $310.00, so check the $10.00 difference before anyone pays.",
    metricLabel: "Unexplained difference",
    metricValue: "$10.00",
    metricNote: "$300.00 in recorded buy-ins vs. $310.00 in final stacks",
    rows: settlementExample.map(({ name, cashOut }) => [name, `${formatCurrency(cashOut)} out`]),
  },
  {
    id: "reconcile",
    shortLabel: "Reconcile",
    title: "One missing add-on explains the gap.",
    description:
      "Casey remembers taking another $10.00 in chips. The host records the add-on, bringing Casey’s total buy-ins to $50.00.",
    metricLabel: "Corrected buy-ins",
    metricValue: "$310.00",
    metricNote: "Matches $310.00 in final stacks",
    rows: [
      ["Recorded buy-ins", "$300.00"],
      ["Casey add-on", "+$10.00"],
      ["Corrected buy-ins", "$310.00"],
      ["Final stacks", "$310.00"],
    ],
  },
  {
    id: "payments",
    shortLabel: "Settle",
    title: "Five net results become four payments.",
    description:
      "Mainpot matches the three losing balances with the two winning balances. Once these transfers are made, every player is square.",
    metricLabel: "After payments",
    metricValue: "0 open balances",
    metricNote: "Players send $132.75 directly to each other",
    rows: examplePayments.map(({ from, to, amount }) => [`${from} → ${to}`, formatCurrency(amount)]),
  },
] as const;

export default function SettlementWalkthrough() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (paused || reducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % stages.length);
    }, 4800);
    return () => window.clearInterval(timer);
  }, [paused, reducedMotion]);

  const active = stages[activeIndex];

  function selectStage(index: number, focusTab = false) {
    setActiveIndex(index);
    setPaused(true);
    if (focusTab) document.getElementById(`walkthrough-tab-${stages[index].id}`)?.focus();
  }

  return (
    <div className={guide.walkthrough}>
      <header className={guide.walkthroughHeader}>
        <div className={guide.headingRow}>
          <p className="font-semibold">Five-player example</p>
          {!reducedMotion && (
            <button type="button" className={`${guide.action} gap-2 text-sm`} onClick={() => setPaused(!paused)}
              aria-label={paused ? "Play settlement walkthrough" : "Pause settlement walkthrough"}>
              {paused ? <Play aria-hidden size={14} /> : <Pause aria-hidden size={14} />}
              {paused ? "Play" : "Pause"}
            </button>
          )}
        </div>
        <dl className={guide.terms}>
          <div><dt>Stakes</dt><dd>$0.25 / $0.50</dd></div>
          <div><dt>Buy-in</dt><dd>$40.00</dd></div>
          <div><dt>Players</dt><dd>5</dd></div>
        </dl>
      </header>

      <div
        role="tablist"
        aria-label="Settlement walkthrough"
        className={guide.tabs}
        onKeyDown={(event) => {
          const last = stages.length - 1;
          const next = {
            ArrowLeft: activeIndex === 0 ? last : activeIndex - 1,
            ArrowRight: activeIndex === last ? 0 : activeIndex + 1,
            Home: 0,
            End: last,
          }[event.key as "ArrowLeft" | "ArrowRight" | "Home" | "End"];
          if (next === undefined) return;
          event.preventDefault();
          selectStage(next, true);
        }}
      >
        {stages.map((stage, index) => (
          <button key={stage.id} type="button" role="tab" id={`walkthrough-tab-${stage.id}`}
            aria-selected={activeIndex === index} aria-controls="walkthrough-panel"
            tabIndex={activeIndex === index ? 0 : -1} onClick={() => selectStage(index)} onFocus={() => setPaused(true)}>
            {stage.shortLabel}
          </button>
        ))}
      </div>

      <div id="walkthrough-panel" role="tabpanel" aria-labelledby={`walkthrough-tab-${active.id}`}
        tabIndex={0} className={guide.panel} onFocus={() => setPaused(true)}>
        <div className={guide.panelBody}>
          <h3 className={guide.stageHeading}>{active.title}</h3>
          <p>{active.description}</p>
          <dl className={guide.status} data-mismatch={active.id === "cash-outs"}>
            <dt>{active.metricLabel}</dt>
            <dd>{active.metricValue}</dd>
            <dd>{active.metricNote}</dd>
          </dl>
        </div>
        <dl className={guide.rows} aria-label={active.id === "payments" ? "Suggested payments" : "Ledger entries"}>
          {active.rows.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        <div className={guide.nextRow}>
          <span>Step {activeIndex + 1} of {stages.length}</span>
          {activeIndex === stages.length - 1
            ? <a href="#calculator" className={guide.action}>Back to worksheet</a>
            : <button type="button" className={guide.action} onClick={() => selectStage(activeIndex + 1, true)}>
                Next: {stages[activeIndex + 1].shortLabel}
              </button>}
        </div>
      </div>
    </div>
  );
}
