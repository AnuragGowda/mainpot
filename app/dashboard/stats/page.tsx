"use client";

import AccountScreen from "@/components/AccountScreen";
import ProfitLine from "@/components/ProfitLine";
import { formatSignedMoney } from "@/lib/format";
import type { UserStats } from "@/lib/types";
import { useYou } from "@/lib/use-you";

function Stats({ stats }: { stats: UserStats }) {
  const rows: [string, string][] = [
    ["Games", String(stats.gamesPlayed)],
    ["Winning nights", `${stats.winningNights} of ${stats.gamesPlayed}`],
    ...(stats.bestNight > 0 ? [["Best night", formatSignedMoney(stats.bestNight)] as [string, string]] : []),
    ...(stats.timed ? [
      ["Time played", `${stats.timed.hours} ${stats.timed.hours === 1 ? "hour" : "hours"}`] as [string, string],
      ["Per hour", formatSignedMoney(stats.timed.perHour)] as [string, string],
    ] : []),
  ];
  return (
    <>
      <p className="mt-3 text-[min(2.5rem,13vw)] leading-tight font-semibold tracking-tight tabular-nums">{formatSignedMoney(stats.totalPL)}</p>
      <p className="text-gray-600">Your total</p>
      {stats.running.length > 1 ? <ProfitLine points={stats.running} /> : null}
      <dl className="mt-5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 border-t border-(--ante-border) py-2">
            <dt className="text-gray-600">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export default function StatsPage() {
  const { data, loadError, load } = useYou();
  const stats = data?.stats;
  return (
    <AccountScreen title="Your stats" back="/dashboard" backLabel="Back to you" loadError={loadError} onRetry={() => void load()}>
      {!data ? null : !stats ? (
        <p className="mt-3 text-gray-600">Your results could not load. Go back and retry.</p>
      ) : stats.gamesPlayed ? <Stats stats={stats} /> : (
        <p className="mt-3 text-gray-600">No games yet. Finished games land here.</p>
      )}
    </AccountScreen>
  );
}
