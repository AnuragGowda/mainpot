"use client";

import { useState, type PointerEvent } from "react";
import { formatSignedMoney } from "@/lib/format";
import type { UserStats } from "@/lib/types";

const day = (at: string) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const thatNight = (net: number) => `${formatSignedMoney(net)} that night`;
const longest = (texts: string[]) => texts.reduce((found, text) => text.length > found.length ? text : found, "");

const amount = "text-[min(1.75rem,9vw)] leading-tight font-semibold tracking-tight tabular-nums";
const aside = "text-sm text-gray-600";

/** The total, over the line of it after each finished game. Pressing, hovering or arrowing along the line shows that night instead. */
export default function ProfitLine({ points, label }: { points: UserStats["running"]; label: string }) {
  // Games are numbered from 1; the line starts at $0 before the first.
  const [picked, setPicked] = useState<number | null>(null);
  const games = points.length;
  const totals = [0, ...points.map((point) => point.total)];
  const high = Math.max(...totals);
  const low = Math.min(...totals);
  const x = (game: number) => (game / games) * 315;
  const y = (total: number) => 6 + ((high - total) / (high - low || 1)) * 168;
  const now = totals[games];
  const night = picked === null ? undefined : points[picked - 1];
  const shown = night ? picked! : games;
  const spoken = points[shown - 1];
  const clear = () => setPicked(null);

  function pick(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    // The line stops 5 short of the box's 320 units, leaving room for the dot.
    const along = ((event.clientX - box.left) / box.width) * (320 / 315);
    setPicked(Math.min(games, Math.max(1, Math.round(along * games))));
  }

  return (
    <>
      <div data-testid="total" className="mt-2">
        <p className={aside}>{night ? day(night.at) : label}</p>
        <div className="grid">
          <p className="flex flex-wrap items-baseline gap-x-2 [grid-area:1/1]">
            <span className={amount}>{formatSignedMoney(night ? night.total : now)}</span>
            {night ? <span className={aside}>{thatNight(night.net)}</span> : null}
          </p>
          {/* Holds the height of the longest line there could be, so the graph never moves under a finger. */}
          <p aria-hidden className="invisible flex flex-wrap items-baseline gap-x-2 [grid-area:1/1]">
            <span className={`${amount} before:content-[attr(data-text)]`} data-text={longest(totals.map(formatSignedMoney))} />
            {games > 1 ? <span className={`${aside} before:content-[attr(data-text)]`} data-text={longest(points.map((point) => thatNight(point.net)))} /> : null}
          </p>
        </div>
      </div>
      {games > 1 ? (
        <figure className="mt-2">
          {/* pan-y leaves an up or down swipe to the page. */}
          <div data-testid="graph" className="relative cursor-crosshair touch-pan-y select-none [-webkit-touch-callout:none]"
            onPointerDown={pick} onPointerMove={pick} onPointerLeave={clear} onPointerCancel={clear}
            onPointerUp={(event) => { if (event.pointerType !== "mouse") clear(); }}>
            {/* The keyboard's and a screen reader's way along the line. */}
            <input type="range" min={1} max={games} value={shown} onChange={(event) => setPicked(Number(event.target.value))} onBlur={clear}
              aria-label={`Total profit over ${games} games from ${day(points[0].at)} to ${day(points[games - 1].at)}: now ${formatSignedMoney(now)}, highest ${formatSignedMoney(high)}, lowest ${formatSignedMoney(low)}.`}
              aria-valuetext={`${day(spoken.at)}: total ${formatSignedMoney(spoken.total)}, ${thatNight(spoken.net)}`}
              className="peer pointer-events-none absolute inset-0 size-full opacity-0" />
            <svg aria-hidden viewBox="0 0 320 180" preserveAspectRatio="none" className="h-[clamp(7rem,19dvh,11rem)] w-full overflow-visible rounded-lg peer-focus-visible:outline-2 peer-focus-visible:outline-(--ante-accent)">
              <line x1="0" x2="320" y1={y(0)} y2={y(0)} stroke="#9ca3af" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
              {night ? <line x1={x(shown)} x2={x(shown)} y1="0" y2="180" stroke="#9ca3af" vectorEffect="non-scaling-stroke" /> : null}
              <polyline points={totals.map((total, game) => `${x(game)},${y(total)}`).join(" ")} fill="none" stroke="var(--ante-accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              {/* A dot that stays round however far the chart is stretched. */}
              <path d={`M${x(shown)} ${y(totals[shown])}h0`} stroke="var(--ante-accent)" strokeWidth="10" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
          <figcaption className="flex flex-wrap justify-between gap-x-3 text-sm text-gray-600"><span>{day(points[0].at)}</span><span>{day(points[games - 1].at)}</span></figcaption>
        </figure>
      ) : null}
    </>
  );
}
