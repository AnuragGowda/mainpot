"use client";

import { ArrowRight, Check, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

const players = [
  { initials: "AP", name: "Alex", totalIn: "$80", cashOut: "$40" },
  { initials: "MK", name: "Morgan", totalIn: "$120", cashOut: "$160" },
  { initials: "SR", name: "Sam", totalIn: "$80", cashOut: "$120" },
  { initials: "JT", name: "Jordan", totalIn: "$80", cashOut: "$40" },
] as const;

type Phase = "live" | "settling" | "balancing" | "settled";

const phaseInfo = {
  live: { label: "Live", next: "settling", duration: 3600 },
  settling: { label: "Settling", next: "balancing", duration: 2500 },
  balancing: { label: "Balancing", next: "settled", duration: 1200 },
  settled: { label: "Settled", next: null, duration: 0 },
} as const satisfies Record<Phase, { label: string; next: Phase | null; duration: number }>;

const statusStyles = {
  live: "bg-white/10 text-gray-200",
  settling: "bg-amber-400/15 text-amber-100",
  balancing: "bg-amber-400/15 text-amber-100",
  settled: "bg-emerald-400/15 text-emerald-200",
};

export default function HeroGameDemo() {
  const [phase, setPhase] = useState<Phase>("live");
  const [playing, setPlaying] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const demoRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const remaining = useRef<number>(phaseInfo.live.duration);
  const titleId = useId();
  const stageId = useId();
  const advancing = playing && isInView;

  useEffect(() => {
    const demo = demoRef.current;
    if (!demo) return;
    function handleMotionChange(event: MediaQueryListEvent) {
      if (event.matches) setPlaying(false);
    }
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    motion.addEventListener("change", handleMotionChange);
    const observer = new IntersectionObserver(
      ([entry]) => setIsInView(entry.intersectionRatio >= 0.15),
      { threshold: 0.15 },
    );
    observer.observe(demo);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", handleMotionChange);
    };
  }, []);

  useEffect(() => {
    const next = phaseInfo[phase].next;
    if (!advancing || !next) return;

    const started = performance.now();
    let advanced = false;
    const timer = window.setTimeout(() => {
      advanced = true;
      remaining.current = phaseInfo[next].duration;
      setPhase(next);
      if (next === "settled") setPlaying(false);
    }, remaining.current);
    return () => {
      window.clearTimeout(timer);
      if (!advanced) remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    };
  }, [advancing, phase]);

  function togglePlayback() {
    resetTilt();
    if (phase === "settled") {
      remaining.current = phaseInfo.live.duration;
      setPhase("live");
    }
    setPlaying(!playing);
  }

  function tilt(event: React.PointerEvent<HTMLElement>) {
    if (!advancing || event.pointerType !== "mouse" || !cardRef.current) return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    cardRef.current.style.setProperty("--ante-tilt-x", `${((event.clientX - left) / width - 0.5) * 3}deg`);
    cardRef.current.style.setProperty("--ante-tilt-y", `${((event.clientY - top) / height - 0.5) * -3}deg`);
  }

  function resetTilt() {
    cardRef.current?.style.removeProperty("--ante-tilt-x");
    cardRef.current?.style.removeProperty("--ante-tilt-y");
  }

  const control = playing ? "Pause" : phase === "settled" ? "Replay" : "Play";
  const ControlIcon = playing ? Pause : phase === "settled" ? RotateCcw : Play;

  return (
    <section
      ref={demoRef}
      aria-labelledby={titleId}
      className={`mx-auto w-full max-w-lg ${advancing ? "ante-demo-playing" : ""}`}
      onPointerMove={tilt}
      onPointerLeave={resetTilt}
    >
      <div ref={cardRef} className="ante-demo-card rounded-2xl bg-[#0b0c0e] p-4 text-white shadow-xl shadow-gray-950/15 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight">Example game</h2>
          <button
            type="button"
            aria-label={`${control} demo`}
            aria-controls={stageId}
            className="app-touch-row inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/35 bg-white/10 px-3 text-sm font-medium hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            onClick={togglePlayback}
          >
            <ControlIcon aria-hidden="true" className="size-4 shrink-0" />
            {control}
          </button>
        </div>

        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-y border-white/15 py-3 sm:gap-x-7">
          <div className="min-w-0"><dt className="text-sm text-gray-300">Total in</dt><dd className="text-lg font-semibold tabular-nums wrap-anywhere">$360</dd></div>
          <div className="min-w-0"><dt className="text-sm text-gray-300">Opening buy-in</dt><dd className="text-lg font-semibold tabular-nums wrap-anywhere">$40</dd></div>
          <div className="min-w-0"><dt className="text-sm text-gray-300">Players</dt><dd className="text-lg font-semibold tabular-nums wrap-anywhere">4</dd></div>
        </dl>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-sm font-medium text-gray-300">The Basement Game</p>
          <p role="status" className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusStyles[phase]}`}>
            {phaseInfo[phase].label}
          </p>
        </div>

        <div id={stageId} className="ante-demo-stage mt-2 flex flex-col rounded-xl text-gray-900">
          {phase === "live" || phase === "settling" ? (
            <>
              <p className="border-b border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 sm:px-4">
                {phase === "live" ? "Host-confirmed buy-ins" : "Cash-outs · 4 of 4 entered"}
              </p>
              <ul className="flex flex-1 flex-col divide-y divide-gray-200">
                {players.map(({ initials, name, totalIn, cashOut }) => (
                  <li key={name} className="flex min-h-10 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 px-[12px] py-1.5 text-sm sm:px-4">
                    <span aria-hidden="true" className="grid size-[28px] shrink-0 place-items-center rounded-full bg-white text-[12px] font-semibold text-gray-700">{initials}</span>
                    <span className="font-medium wrap-anywhere">{name}</span>
                    <span className="ml-auto font-semibold tabular-nums">{phase === "live" ? totalIn : cashOut}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : phase === "balancing" ? (
            <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
              <span className="grid size-9 place-items-center rounded-full bg-emerald-100 text-emerald-800"><Check aria-hidden="true" className="size-5" /></span>
              <p className="mt-2 text-lg font-semibold">Totals match</p>
              <p className="mt-1 text-sm text-gray-700">Preparing the payment list</p>
              <div aria-hidden="true" className="mt-4 h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-gray-200">
                <span className="ante-balance-progress block h-full rounded-full bg-emerald-700" />
              </div>
            </div>
          ) : (
            <>
              <p className="rounded-t-xl border-b border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 sm:px-4">Two payments settle the table</p>
              <ul className="flex flex-1 flex-col justify-center gap-2 p-2 sm:p-3">
                {[["A", "Alex", "M", "Morgan"], ["J", "Jordan", "S", "Sam"]].map(([fromInitial, from, toInitial, to]) => (
                  <li key={from} className="ante-settlement-payment text-sm font-medium">
                    <span className="inline-flex min-w-0 items-center gap-1 sm:gap-1.5">
                      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-gray-200 text-xs text-gray-800">{fromInitial}</span>
                      <span className="wrap-anywhere">{from}</span>
                    </span>
                    <ArrowRight aria-hidden="true" className="size-5 shrink-0 text-gray-600" />
                    <span className="sr-only">pays</span>
                    <span className="inline-flex min-w-0 items-center gap-1 sm:gap-1.5">
                      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-violet-100 text-xs text-violet-800">{toInitial}</span>
                      <span className="wrap-anywhere">{to}</span>
                    </span>
                    <span className="ml-auto shrink-0 rounded-md bg-emerald-100 px-1.5 py-1 font-semibold tabular-nums text-emerald-800">$40</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
