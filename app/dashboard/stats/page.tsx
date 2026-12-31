"use client";

import AccountScreen from "@/components/AccountScreen";
import Leaderboard from "@/components/Leaderboard";
import StatsView from "@/components/StatsView";
import { useYou } from "@/lib/use-you";

export default function StatsPage() {
  const { data, loadError, load } = useYou();
  const stats = data?.stats;
  return (
    <AccountScreen title="Your stats" back="/dashboard" backLabel="Back to you" loadError={loadError} onRetry={() => void load()}>
      {data ? (
        <>
          {!stats ? (
            <p className="mt-3 text-gray-600">Your results could not load. Go back and retry.</p>
          ) : stats.gamesPlayed ? <StatsView stats={stats} label="Your total" /> : (
            <p className="mt-3 text-gray-600">No games yet. Finished games land here.</p>
          )}
          <Leaderboard userId={data.user.id}
            you={stats ? { name: data.profile?.display_name || data.user.email?.split("@")[0] || "Player", totalPL: stats.totalPL } : null} />
        </>
      ) : null}
    </AccountScreen>
  );
}
