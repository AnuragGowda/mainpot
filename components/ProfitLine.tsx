import { formatSignedMoney } from "@/lib/format";
import type { UserStats } from "@/lib/types";

const day = (at: string) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Total profit after each finished game, starting at $0. */
export default function ProfitLine({ points }: { points: UserStats["running"] }) {
  const totals = [0, ...points.map((point) => point.total)];
  const high = Math.max(...totals);
  const low = Math.min(...totals);
  const x = (index: number) => 6 + (index / points.length) * 308;
  const y = (total: number) => 6 + ((high - total) / (high - low || 1)) * 108;
  const now = totals[totals.length - 1];
  const first = day(points[0].at);
  const last = day(points[points.length - 1].at);
  return (
    <figure className="mt-2">
      <p className="text-right font-semibold tabular-nums">{formatSignedMoney(now)}</p>
      <svg viewBox="0 0 320 120" role="img" className="w-full"
        aria-label={`Total profit over ${points.length} games from ${first} to ${last}: now ${formatSignedMoney(now)}, highest ${formatSignedMoney(high)}, lowest ${formatSignedMoney(low)}.`}>
        <line x1="6" x2="314" y1={y(0)} y2={y(0)} stroke="#9ca3af" strokeDasharray="4 4" />
        <polyline points={totals.map((total, index) => `${x(index)},${y(total)}`).join(" ")} fill="none" stroke="var(--ante-accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(points.length)} cy={y(now)} r="5" fill="var(--ante-accent)" />
      </svg>
      <figcaption className="flex flex-wrap justify-between gap-x-3 text-sm text-gray-600"><span>{first}</span><span>{last}</span></figcaption>
    </figure>
  );
}
