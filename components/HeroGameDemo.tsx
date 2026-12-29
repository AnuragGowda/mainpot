"use client";

import Image from "next/image";
import { Check } from "lucide-react";
import { useId, useRef, useState } from "react";
import { PENCIL_CIRCLE_PATH } from "@/components/PencilCircle";
import {
  evaluateHeroDemo,
  formatDemoAmount,
  HERO_DEMO_INITIAL_CHIPS,
} from "@/lib/settlement-example";
import styles from "./public-paper.module.css";

export default function HeroGameDemo() {
  const [chips, setChips] = useState<Record<string, string>>(HERO_DEMO_INITIAL_CHIPS);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const resultId = useId();
  const demo = evaluateHeroDemo(chips);

  function handleReset() {
    setChips(HERO_DEMO_INITIAL_CHIPS);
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
      <div className={styles.ticket}>
        <div className={styles.ticketHeading}>
          <div className={styles.ticketTitleGroup}>
            <h2 id={titleId}>Example game</h2>
            {demo.changed ? (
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
            role="status"
            className={`${styles.pencilBadge} ${demo.balanced ? styles.badgeEven : styles.badgeOff}`}
          >
            {demo.balanced ? <Check aria-hidden="true" size={14} strokeWidth={2.75} /> : null}
            <span>{demo.badgeText}</span>
            <svg className={styles.pencilRing} aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none" fill="none">
              <path d={PENCIL_CIRCLE_PATH} stroke="currentColor" strokeLinecap="round" strokeWidth="1.65" />
            </svg>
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
                    aria-invalid={row.invalid || undefined}
                    aria-controls={resultId}
                    value={row.raw}
                    onChange={(event) => {
                      const next = event.target.value;
                      setChips((current) => ({ ...current, [row.id]: next }));
                    }}
                    className={styles.demoInput}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div id={resultId} aria-live="polite" className={styles.demoResult}>
          <div className={styles.demoResultHeader}>
            <h3>Who pays whom</h3>
            <span className={styles.demoTotals}>
              {demo.totalOut === null
                ? `${formatDemoAmount(demo.totalIn)} in`
                : `${formatDemoAmount(demo.totalIn)} in · ${formatDemoAmount(demo.totalOut)} out`}
            </span>
          </div>
          {demo.hasInvalid ? (
            <p className={styles.demoMessage}>
              Enter a valid final chip amount for each player so totals can match.
            </p>
          ) : !demo.balanced ? (
            <p className={styles.demoMessage}>
              Totals must match before settling up.
            </p>
          ) : demo.transfers.length > 0 ? (
            <ul aria-label="Suggested payments" className={styles.transfers}>
              {demo.transfers.map(({ from, to, amount }) => (
                <li key={`${from}-${to}`}>
                  <span>{from} pays {to}</span>
                  <strong>{formatDemoAmount(amount)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.demoMessage}>
              No payments needed — everyone is square.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
