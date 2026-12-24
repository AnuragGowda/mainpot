"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleDollarSign,
  Pause,
  Play,
  ReceiptText,
  Scale,
} from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { examplePayments, settlementExample } from "@/lib/settlement-example";

const stages = [
  {
    id: "buy-ins",
    shortLabel: "Record",
    eyebrow: "Live ledger",
    title: "Every chip purchase creates an entry.",
    description:
      "Count opening buy-ins, rebuys, and add-ons for the players who received the chips. This ledger starts with $300.00 in recorded buy-ins.",
    metricLabel: "Recorded buy-ins",
    metricValue: "$300.00",
    metricNote: "Five opening buy-ins, two rebuys, one add-on",
    icon: ReceiptText,
    rows: settlementExample.map(({ name, recordedBuyIns }) => [name, `${formatCurrency(recordedBuyIns)} in`]),
  },
  {
    id: "cash-outs",
    shortLabel: "Cash out",
    eyebrow: "Last hand",
    title: "The final stacks total $310.00.",
    description:
      "The final chips are worth $10.00 more than the recorded purchases. Check the entries before anyone pays.",
    metricLabel: "Reconciliation gap",
    metricValue: "$10.00 over",
    metricNote: "Cash-outs exceed recorded buy-ins",
    icon: CircleDollarSign,
    rows: settlementExample.map(({ name, cashOut }) => [name, `${formatCurrency(cashOut)} out`]),
  },
  {
    id: "reconcile",
    shortLabel: "Reconcile",
    eyebrow: "Ledger review",
    title: "One missing add-on explains the gap.",
    description:
      "Casey remembers taking another $10.00 in chips. The host records the add-on, bringing Casey’s total buy-ins to $50.00.",
    metricLabel: "Reconciliation",
    metricValue: "$310.00 = $310.00",
    metricNote: "Money in now matches chips out",
    icon: Scale,
    rows: [
      ["Recorded buy-ins", "$300.00"],
      ["Casey add-on", "+$10.00"],
      ["Corrected bank", "$310.00"],
      ["Final stacks", "$310.00"],
    ],
  },
  {
    id: "payments",
    shortLabel: "Settle",
    eyebrow: "Final settlement",
    title: "Five net results become four payments.",
    description:
      "Mainpot matches the three losing balances with the two winning balances. Once these transfers are made, every player is square.",
    metricLabel: "After payments",
    metricValue: "0 open balances",
    metricNote: "$132.75 routed between players",
    icon: Check,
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
  const Icon = active.icon;

  return (
    <div className="overflow-hidden rounded-xl border border-gray-300 bg-white">
      <header className="bg-[#111512] px-4 py-4 text-white sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-base font-semibold">Five-player example</p>
          {!reducedMotion ? (
            <button
              type="button"
              onClick={() => setPaused((current) => !current)}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-white/15 px-3 text-sm font-medium text-gray-200 transition hover:border-white/25 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              aria-label={paused ? "Play settlement walkthrough" : "Pause settlement walkthrough"}
            >
              {paused ? <Play aria-hidden className="h-3.5 w-3.5" /> : <Pause aria-hidden className="h-3.5 w-3.5" />}
              <span>{paused ? "Play" : "Pause"}</span>
            </button>
          ) : null}
        </div>

        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/20 pt-3">
          {[
            ["Stakes", "$0.25 / $0.50"],
            ["Buy-in", "$40.00"],
            ["Players", "5"],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-sm text-gray-300">{label}</dt>
              <dd className="text-sm font-semibold wrap-anywhere tabular-nums text-gray-100">{value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <div
        role="tablist"
        aria-label="Settlement walkthrough"
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,3.75rem),1fr))] border-b border-gray-200 bg-white px-2 sm:px-4"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const direction = event.key === "ArrowRight" ? 1 : -1;
          const nextIndex = (activeIndex + direction + stages.length) % stages.length;
          setActiveIndex(nextIndex);
          setPaused(true);
          document.getElementById(`walkthrough-tab-${stages[nextIndex].id}`)?.focus();
        }}
      >
        {stages.map((stage, index) => (
          <button
            key={stage.id}
            type="button"
            role="tab"
            id={`walkthrough-tab-${stage.id}`}
            aria-selected={activeIndex === index}
              aria-controls="walkthrough-panel"
            tabIndex={activeIndex === index ? 0 : -1}
            onClick={() => {
              setActiveIndex(index);
              setPaused(true);
            }}
            className={`relative min-h-12 px-1 text-sm font-semibold wrap-anywhere transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gray-950 ${
              activeIndex === index ? "text-gray-950" : "text-gray-600 hover:text-gray-950"
            }`}
          >
            {stage.shortLabel}
            <span
              aria-hidden
              className={`absolute inset-x-1 bottom-0 h-0.5 transition-colors ${
                activeIndex === index ? "bg-gray-950" : "bg-transparent"
              }`}
            />
          </button>
        ))}
      </div>

      <div
        key={active.id}
        id="walkthrough-panel"
        role="tabpanel"
        aria-labelledby={`walkthrough-tab-${active.id}`}
        className="grid gap-6 bg-[#f3f5f2] p-4 sm:p-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-8 lg:p-8"
      >
        <div className="flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-gray-600">
              <Icon aria-hidden className="size-4 shrink-0" />
              <p className="text-sm font-medium">{active.eyebrow}</p>
            </div>
            <h3 className="mt-2 text-xl font-semibold tracking-tight text-gray-950">{active.title}</h3>
            <p className="mt-3 text-sm leading-7 text-gray-600">{active.description}</p>
          </div>

          <dl className="mt-6 border-t border-gray-300 pt-4">
            <dt className="text-xs font-medium text-gray-600">{active.metricLabel}</dt>
            <dd className={`mt-1 text-xl font-semibold tabular-nums ${active.id === "cash-outs" ? "text-amber-700" : "text-gray-950"}`}>
              {active.metricValue}
            </dd>
            <dd className="mt-1 text-xs leading-5 text-gray-600">{active.metricNote}</dd>
          </dl>
        </div>

        <div className="min-w-0 divide-y divide-gray-200">
          <div className="flex flex-wrap justify-between gap-x-3 px-1 py-2 text-sm font-medium text-gray-700">
            <span>{active.id === "payments" ? "Payment route" : "Ledger entry"}</span>
            <span>{active.id === "payments" ? "Send" : "Amount"}</span>
          </div>
          <div className="divide-y divide-gray-100">
            {active.rows.map(([label, value]) => (
              <div key={label} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 py-2 text-sm">
                <span className="min-w-0 wrap-anywhere font-medium text-gray-800">{label}</span>
                <span className="font-semibold wrap-anywhere tabular-nums text-gray-950">{value}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-3 text-sm">
            <span className="font-medium text-gray-600">Step {activeIndex + 1} of {stages.length}</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-gray-700">
              {activeIndex === stages.length - 1 ? "All balances closed" : stages[activeIndex + 1].shortLabel}
              {activeIndex === stages.length - 1 ? (
                <Check aria-hidden className="size-4 shrink-0 text-emerald-700" />
              ) : (
                <ArrowRight aria-hidden className="size-4 shrink-0" />
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
