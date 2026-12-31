import { formatSignedMoney } from "@/lib/format";
import type { UserStats } from "@/lib/types";

const day = (at: string) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Total profit after each finished game, starting at $0. */
export default function ProfitLine({ points }: { points: UserStats["running"] }) {
  const totals = [0, ...points.map((point) => point.total)];
  const high = Math.max(...totals);
  const low = Math.min(...totals);
  const x = (index: number) => (index / points.length) * 315;
  const y = (total: number) => 6 + ((high - total) / (high - low || 1)) * 168;
  const now = totals[totals.length - 1];
  const first = day(points[0].at);
  const last = day(points[points.length - 1].at);
  return (
    <figure className="mt-3 flex flex-1 flex-col">
      <p className="text-right font-semibold tabular-nums">{formatSignedMoney(now)}</p>
      <svg viewBox="0 0 320 180" role="img" preserveAspectRatio="none" className="min-h-40 w-full flex-1"
        aria-label={`Total profit over ${points.length} games from ${first} to ${last}: now ${formatSignedMoney(now)}, highest ${formatSignedMoney(high)}, lowest ${formatSignedMoney(low)}.`}>
        <line x1="0" x2="320" y1={y(0)} y2={y(0)} stroke="#9ca3af" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <polyline points={totals.map((total, index) => `${x(index)},${y(total)}`).join(" ")} fill="none" stroke="var(--ante-accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {/* A dot that stays round however far the chart is stretched. */}
        <path d={`M${x(points.length)} ${y(now)}h0`} stroke="var(--ante-accent)" strokeWidth="10" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex flex-wrap justify-between gap-x-3 text-sm text-gray-600"><span>{first}</span><span>{last}</span></figcaption>
    </figure>
  );
}
