import ProfitLine, { day } from "@/components/ProfitLine";
import { formatMoney, formatSignedMoney, round2 } from "@/lib/format";
import type { UserStats } from "@/lib/types";

/** One person's results: yours, or what a friend may see, which has no money in or hours. */
export default function StatsView({ stats, label }: { stats: UserStats; label: string }) {
  const { gamesPlayed, winningNights, bestNight, worstNight, totalPL, moneyIn, timed } = stats;
  const rows: [name: string, value: string, date?: string][] = [
    ["Games", String(gamesPlayed)],
    ["Winning nights", `${winningNights} of ${gamesPlayed}`],
  ];
  if (bestNight) rows.push(["Best night", formatSignedMoney(bestNight.net), day(bestNight.at)]);
  if (worstNight) rows.push(["Worst night", formatSignedMoney(worstNight.net), day(worstNight.at)]);
  if (gamesPlayed > 1) rows.push(["Average night", formatSignedMoney(round2(totalPL / gamesPlayed))]);
  if (moneyIn) rows.push(["Put in", formatMoney(moneyIn)]);
  if (timed) rows.push(["Time played", `${timed.hours} ${timed.hours === 1 ? "hour" : "hours"}`], ["Per hour", formatSignedMoney(timed.perHour)]);
  return (
    <>
      <ProfitLine points={stats.running} label={label} />
      <dl className="mt-5">
        {rows.map(([name, value, date]) => (
          <div key={name} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 border-t border-(--ante-border) py-2">
            <dt className="text-gray-600">{name}{date ? <span className="block text-sm">{date}</span> : null}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
