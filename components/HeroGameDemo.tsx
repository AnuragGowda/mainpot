"use client";

import Image from "next/image";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { calculateMinTransfers } from "@/lib/settlement";
import styles from "./public-paper.module.css";

const players = [
  { name: "Alex", totalIn: 40, cashOut: 20 },
  { name: "Morgan", totalIn: 40, cashOut: 60 },
  { name: "Sam", totalIn: 40, cashOut: 25 },
  { name: "Jordan", totalIn: 40, cashOut: 50 },
];

const correction = { name: "Sam", amount: 5 };
const corrected = players.map(player => ({
  ...player,
  cashOut: player.cashOut + (player.name === correction.name ? correction.amount : 0),
}));
const totalIn = players.reduce((sum, player) => sum + player.totalIn, 0);
const counted = players.reduce((sum, player) => sum + player.cashOut, 0);
const balanced = corrected.reduce((sum, player) => sum + player.cashOut, 0);
const transfers = calculateMinTransfers(corrected.map(({ name, totalIn, cashOut }) => ({
  playerId: name, name, net: cashOut - totalIn,
})));

const phases = {
  live: { next: "settling", duration: 3600 },
  settling: { next: "balancing", duration: 2500 },
  balancing: { next: "settled", duration: 1200 },
  settled: { next: null, duration: 0 },
} as const;

type Phase = keyof typeof phases;

export default function HeroGameDemo() {
  const [phase, setPhase] = useState<Phase>("live");
  const [playing, setPlaying] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const ticket = useRef<HTMLDivElement>(null);
  const remaining = useRef<{ phase: Phase; duration: number }>({ phase: "live", duration: phases.live.duration });
  const titleId = useId();
  const stageId = useId();
  const advancing = playing && isInView;
  const reconciled = phase === "balancing" || phase === "settled";
  const playLabel = playing ? "Pause" : phase === "settled" ? "Replay" : "Play";
  const PlayIcon = playing ? Pause : phase === "settled" ? RotateCcw : Play;

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    function handleMotionChange(event: MediaQueryListEvent) {
      if (event.matches) setPlaying(false);
    }
    motion.addEventListener("change", handleMotionChange);
    const observer = new IntersectionObserver(
      ([entry]) => setIsInView(entry.intersectionRatio >= 0.15),
      { threshold: 0.15 },
    );
    if (ticket.current) observer.observe(ticket.current);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", handleMotionChange);
    };
  }, []);

  useEffect(() => {
    const next = phases[phase].next;
    if (!advancing || !next) return;

    const started = performance.now();
    let advanced = false;
    const timer = window.setTimeout(() => {
      advanced = true;
      remaining.current = { phase: next, duration: phases[next].duration };
      setPhase(next);
      if (next === "settled") setPlaying(false);
    }, remaining.current.duration);
    return () => {
      window.clearTimeout(timer);
      if (!advanced && remaining.current.phase === phase) {
        remaining.current.duration = Math.max(0, remaining.current.duration - (performance.now() - started));
      }
    };
  }, [advancing, phase]);

  function goToPhase(next: Phase) {
    remaining.current = { phase: next, duration: phases[next].duration };
    setPhase(next);
  }

  function togglePlayback() {
    if (phase === "settled") goToPhase("live");
    setPlaying(!playing);
  }

  function advanceManually() {
    setPlaying(false);
    goToPhase(phases[phase].next ?? "live");
  }

  return (
    <section aria-labelledby={titleId} className={styles.scene}>
      <Image className={styles.ace} src="/illustrations/mainpot-ace.svg" alt="" width={745} height={563} unoptimized preload />
      <div ref={ticket} className={styles.ticket}>
        <div className={styles.ticketHeading}>
          <h2 id={titleId}>Example game</h2>
          <p role="status" className={reconciled ? styles.balanced : styles.short}>
            {reconciled ? "Balanced" : `$${totalIn - counted} short`}
            {!reconciled && <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none" fill="none">
              <path d="M62 4 C42 3 2 10 2 24 C2 39 61 39 86 28 C106 19 99 3 72 3 C54 3 32 8 25 11" stroke="currentColor" strokeLinecap="round" strokeWidth="1.65" />
            </svg>}
          </p>
        </div>

        <dl className={styles.totals}>
          <div><dt>Buy-ins</dt><dd>${totalIn}</dd></div>
          <div><dt>Cash-outs</dt><dd>${reconciled ? balanced : counted}</dd></div>
        </dl>

        <div id={stageId} aria-live="polite" className={styles.stage}>
          {phase === "live" && <p>Check the count before settling up.</p>}
          {phase === "settling" && <p>Sam found a $5 chip. His cash-out goes from $25 to $30.</p>}
          {phase === "balancing" && <p>Both totals are $160. The table can settle up.</p>}
          {phase === "settled" && (
            <>
              <ul aria-label="Suggested payments" className={styles.transfers}>
                {transfers.map(({ from, to, amount }) => (
                  <li key={from}><span>{from} pays {to}</span><strong>${amount}</strong></li>
                ))}
              </ul>
              <p>Players send these payments directly.</p>
            </>
          )}
        </div>
        <div className={styles.demoControls}>
          <button type="button" onClick={advanceManually} aria-controls={stageId} className={styles.demoNext}>
            {{ live: "Recount the chips", settling: "Add $5", balancing: "See who pays whom", settled: "Reset example" }[phase]}
          </button>
          <button type="button" onClick={togglePlayback} aria-controls={stageId} aria-label={`${playLabel} demo`} className={styles.play}>
            <PlayIcon aria-hidden="true" size={15} />
            {playLabel} demo
          </button>
        </div>
        {phase === "balancing" && (
          <div aria-hidden="true" className={styles.progress}>
            <span style={{ animationPlayState: advancing ? "running" : "paused" }} />
          </div>
        )}
        <details className={styles.ledger}>
          <summary>View player ledger</summary>
          <table role="table">
            <thead><tr><th scope="col">Player</th><th scope="col">Buy-in</th><th scope="col">Cash-out</th></tr></thead>
            <tbody role="rowgroup">
              {(reconciled ? corrected : players).map(({ name, totalIn, cashOut }) => (
                <tr key={name} role="row">
                  <th scope="row">{name}</th>
                  <td><span aria-hidden="true">Buy-in</span>${totalIn}</td>
                  <td><span aria-hidden="true">Cash-out</span>${cashOut}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </section>
  );
}
