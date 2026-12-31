"use client";

import { notFound, useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AccountScreen from "@/components/AccountScreen";
import AceWait from "@/components/AceWait";
import { REMOVING } from "@/components/Leaderboard";
import StatsView from "@/components/StatsView";
import Button from "@/components/ui/Button";
import { keep } from "@/lib/account-memory";
import { getFriends, nameOf, type FriendItem } from "@/lib/friends";
import { withTimeout } from "@/lib/request-timeout";
import { computeUserStats, getFriendResults } from "@/lib/stats";
import type { UserStats } from "@/lib/types";
import { useYou } from "@/lib/use-you";

/** One friend's stats. Anyone else's address is a page that is not there. */
export default function FriendStatsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, loadError, load: loadYou } = useYou();
  const userId = data?.user.id;
  // Undefined while loading, null for someone who is not a friend.
  const [friend, setFriend] = useState<FriendItem | null>();
  /** Null when their results could not be read. */
  const [stats, setStats] = useState<UserStats | null>();
  const [friendFailed, setFriendFailed] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setFriendFailed(null);
    try {
      const friends = await withTimeout(getFriends(userId), "Friends took too long.");
      const found = friends.find((item) => item.profile.id === id) ?? null;
      setFriend(found);
      if (found) setStats(await withTimeout(getFriendResults(id), "Results took too long.").then(computeUserStats, () => null));
    } catch (error) {
      setFriendFailed(error instanceof Error ? error.message : "Could not load this page.");
    }
  }, [userId, id]);
  useEffect(() => { void load(); }, [load]);

  if (friend === null) notFound();

  return (
    <AccountScreen title={friend ? nameOf(friend.profile) : undefined} back="/dashboard/stats" backLabel="Back to your stats"
      loadError={loadError ?? friendFailed} onRetry={() => void (data ? load() : loadYou())}>
      {friend ? (
        <>
          {stats === undefined ? <AceWait label="Loading their results" className="mt-10" />
            : stats === null ? <p className="mt-3 text-gray-600">Their results could not load.</p>
              : stats.gamesPlayed ? <StatsView stats={stats} label="Total" />
                : <p className="mt-3 text-gray-600">No games yet.</p>}
          <Button variant="danger" fullWidth className="mt-10 h-auto! min-h-[54px] py-2" onClick={() => {
            keep(REMOVING, friend);
            router.replace("/dashboard/stats");
          }}>Remove friend</Button>
        </>
      ) : null}
    </AccountScreen>
  );
}
