import ProfitLine from "@/components/ProfitLine";
import { formatSignedMoney, round2 } from "@/lib/format";
import type { UserStats } from "@/lib/types";

/** A night's date, with its year only when that is not this one. */
const short = (at: string) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });

/** One person's results: yours, or what a friend may see, which has no hours. */
export default function StatsView({ stats, label }: { stats: UserStats; label: string }) {
  const { gamesPlayed, winningNights, bestNight, worstNight, totalPL, hours } = stats;
  const rows: [name: string, value: string][] = [
    ["Games", String(gamesPlayed)],
    ["Winning nights", `${winningNights} of ${gamesPlayed}`],
  ];
  if (bestNight) rows.push([`Best night, ${short(bestNight.at)}`, formatSignedMoney(bestNight.net)]);
  if (worstNight) rows.push([`Worst night, ${short(worstNight.at)}`, formatSignedMoney(worstNight.net)]);
  if (gamesPlayed > 1) rows.push(["Average night", formatSignedMoney(round2(totalPL / gamesPlayed))]);
  if (hours) rows.push(["Time played", `${hours} ${hours === 1 ? "hour" : "hours"}`]);
  return (
    <>
      <ProfitLine points={stats.running} label={label} />
      <dl className="mt-3 grid grid-cols-2 gap-x-4">
        {rows.map(([name, value]) => (
          <div key={name} className="border-t border-(--ante-border) py-1.5">
            <dt className="text-sm text-gray-600">{name}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
