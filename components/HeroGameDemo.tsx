"use client";

import Image from "next/image";
import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import PencilCircle from "@/components/PencilCircle";
import { createHeroDemoPlayback, HERO_DEMO_FINISHED } from "@/lib/hero-demo-playback";
import {
  evaluateHeroDemo,
  formatDemoAmount,
  HERO_DEMO_INITIAL_CHIPS,
} from "@/lib/settlement-example";
import styles from "./public-paper.module.css";

export default function HeroGameDemo() {
  const [playback] = useState(createHeroDemoPlayback);
  const { chips, frame, paused, canPause } = useSyncExternalStore(
    playback.subscribe,
    playback.getView,
    () => HERO_DEMO_FINISHED,
  );
  const ticketRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const resultId = useId();
  const demo = evaluateHeroDemo(chips);
  const playing = frame !== null;
  const counting = frame?.counting ?? false;
  // While playing, the finished list holds the space and reveals one payment at a time.
  const transfers = playing ? evaluateHeroDemo(HERO_DEMO_INITIAL_CHIPS).transfers : demo.transfers;
  const message = counting
    ? "Counting chips…"
    : demo.hasInvalid
      ? "Enter a valid final chip amount for each player so totals can match."
      : !demo.balanced
        ? "Totals must match before settling up."
        : transfers.length === 0
          ? "No payments needed — everyone is square."
          : null;

  useEffect(() => {
    const ticket = ticketRef.current;
    if (!ticket) return;
    // A field focused before hydration never fires onFocus.
    if (ticket.contains(document.activeElement) && document.activeElement?.tagName === "INPUT") {
      playback.takeOver();
    }
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => playback.setEnvironment({ reducedMotion: motion.matches });
    const syncHidden = () => playback.setEnvironment({ hidden: document.visibilityState === "hidden" });
    const observer = new IntersectionObserver(
      ([entry]) => playback.setEnvironment({ inView: entry.isIntersecting }),
      { threshold: 0.15 },
    );
    syncMotion();
    syncHidden();
    observer.observe(ticket);
    motion.addEventListener("change", syncMotion);
    document.addEventListener("visibilitychange", syncHidden);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", syncMotion);
      document.removeEventListener("visibilitychange", syncHidden);
      playback.setEnvironment({ inView: false });
    };
  }, [playback]);

  function handleReset() {
    playback.reset();
    firstInputRef.current?.focus();
  }

  return (
    <section aria-labelledby={titleId} className={styles.scene}>
      <Image
        className={styles.ace}
        src="/illustrations/mainpot-ace.svg"
        alt=""
        width={745}
        height={563}
        unoptimized
        preload
      />
      <div ref={ticketRef} className={styles.ticket}>
        <div className={styles.ticketHeading}>
          <div className={styles.ticketTitleGroup}>
            <h2 id={titleId}>Example game</h2>
            {!playing && demo.changed ? (
              <button
                type="button"
                onClick={handleReset}
                aria-controls={resultId}
                className={styles.demoReset}
              >
                Reset
              </button>
            ) : null}
          </div>
          <p
            key={demo.badgeText}
            className={`${styles.pencilBadge} ${demo.balanced ? styles.badgeEven : styles.badgeOff} ${counting ? styles.badgeHidden : playing ? styles.badgeDraw : ""}`}
          >
            <PencilCircle>
              {demo.balanced ? <Check aria-hidden="true" size={14} strokeWidth={2.75} /> : null}
              <span>{demo.badgeText}</span>
            </PencilCircle>
          </p>
        </div>

        <div className={styles.demoTable}>
          <div className={styles.demoColumns} aria-hidden="true">
            <span>Player</span>
            <span>Buy-in</span>
            <span>Final chips</span>
          </div>
          <ul className={styles.demoRows}>
            {demo.rows.map((row, index) => (
              <li key={row.id} className={styles.demoRow}>
                <span className={styles.demoName}>{row.name}</span>
                <span className={styles.demoIn}>
                  <span className="sr-only">Bought in </span>
                  {formatDemoAmount(row.boughtIn)}
                </span>
                <div className={styles.demoFieldWrap}>
                  <span aria-hidden="true" className={styles.demoPrefix}>$</span>
                  <input
                    ref={index === 0 ? firstInputRef : undefined}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-label={`Final chips for ${row.name}`}
                    aria-invalid={(!playing && row.invalid) || undefined}
                    aria-controls={resultId}
                    value={row.raw}
                    onFocus={playback.takeOver}
                    onChange={(event) => playback.edit(row.id, event.target.value)}
                    className={styles.demoInput}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div
          id={resultId}
          role="status"
          aria-live={playing ? "off" : undefined}
          className={styles.demoResult}
        >
          <span className="sr-only">{demo.badgeText}. </span>
          <div className={styles.demoResultHeader}>
            <h3>Who pays whom</h3>
            <span className={styles.demoTotals}>
              {demo.totalOut === null
                ? `${formatDemoAmount(demo.totalIn)} in`
                : `${formatDemoAmount(demo.totalIn)} in · ${formatDemoAmount(demo.totalOut)} out`}
            </span>
          </div>
          <div className={styles.demoOutcome}>
            {playing || !message ? (
              <ul aria-label="Suggested payments" className={styles.transfers}>
                {transfers.map(({ from, to, amount }, index) => (
                  <li
                    key={`${from}-${to}`}
                    className={frame && index >= frame.payments ? styles.transferPending : undefined}
                  >
                    <span>{from} pays {to}</span>
                    <strong>{formatDemoAmount(amount)}</strong>
                  </li>
                ))}
              </ul>
            ) : null}
            {message ? (
              <p className={`${styles.demoMessage} ${playing ? styles.demoMessageOver : ""}`}>{message}</p>
            ) : null}
          </div>
        </div>

        <div className={styles.demoFooter}>
          <p>Change anyone&apos;s chips to try it</p>
          <button
            type="button"
            onClick={playback.togglePause}
            className={`${styles.demoReset} ${styles.demoPause} ${canPause ? "" : "invisible"}`}
          >
            {paused ? "Play" : "Pause"}
          </button>
        </div>
      </div>
    </section>
  );
}
