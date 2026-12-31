"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import AccountScreen from "@/components/AccountScreen";
import AcePeek from "@/components/AcePeek";
import GameBox from "@/components/GameBox";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { friendLabel, respondToGameInvite, type IncomingGameInviteMetadata } from "@/lib/invites";
import type { FriendStats, UserStats } from "@/lib/types";
import { useYou } from "@/lib/use-you";

const quiet = "min-h-11 rounded-lg px-2 font-semibold text-gray-600 focus-visible:outline-2 focus-visible:outline-(--ante-accent) disabled:opacity-50";
const games = (count: number) => `${count} ${count === 1 ? "game" : "games"}`;

/** The one card: the result so far. The rest is on its own page. */
function ResultCard({ stats }: { stats: UserStats }) {
  const { totalPL, moneyIn, gamesPlayed } = stats;
  const percent = moneyIn ? Math.round((totalPL / moneyIn) * 100) : null;
  return (
    <section aria-label="Your results" className="mt-2">
      <Link href="/dashboard/stats"
        className="flex w-full items-center gap-3 rounded-2xl bg-(--ante-accent) py-3 pr-3 pl-4 text-white lg:py-6 lg:pr-5 lg:pl-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)">
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-white/85 lg:text-base">Your total</span>
          <strong className="block text-[min(2.125rem,11vw)] leading-tight font-semibold tracking-tight whitespace-nowrap tabular-nums lg:text-5xl">{formatSignedMoney(totalPL)}</strong>
          <span className="block text-sm text-white/85 lg:text-base">
            {games(gamesPlayed)}{percent === null || moneyIn === null ? null : `, ${percent < 0 ? "−" : ""}${Math.abs(percent)}% return on ${formatMoney(moneyIn)} in`}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-6 shrink-0" />
      </Link>
    </section>
  );
}

function Leaderboard({ you, friends }: { you: { name: string; totalPL: number; gamesPlayed: number }; friends: FriendStats[] }) {
  const rows = [
    { id: "you", name: you.name, you: true, totalPL: you.totalPL, gamesPlayed: you.gamesPlayed },
    ...friends.map((friend) => ({ id: friend.userId, name: friend.displayName || friend.username || "Player", you: false, totalPL: friend.totalPL, gamesPlayed: friend.gamesPlayed })),
  ].sort((a, b) => b.totalPL - a.totalPL);
  const own = rows.find((row) => row.you)!;
  const top = rows.slice(0, 4);
  return (
    <ol>
      {(top.includes(own) ? top : [...rows.slice(0, 3), own]).map((row) => (
        <li key={row.id} className="flex min-h-[52px] items-center gap-3 border-t border-(--ante-border) py-1">
          {/* Equal totals share a place. */}
          <span className="w-6 shrink-0 text-gray-600 tabular-nums">{1 + rows.filter((other) => other.totalPL > row.totalPL).length}</span>
          <span className="min-w-0 flex-1">
            <strong className="block leading-tight font-semibold"><bdi>{row.name}</bdi>{row.you ? " (you)" : ""}</strong>
            <span className="block text-sm text-gray-600">{games(row.gamesPlayed)}</span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums">{formatSignedMoney(row.totalPL)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Your place among friends, or one line and one button before there are any. */
function Friends({ you, friends }: { you: { name: string; totalPL: number; gamesPlayed: number } | null; friends: FriendStats[] }) {
  if (!friends.length) {
    return (
      <section aria-label="Friends" className="mt-8">
        <p className="text-gray-600">See how you compare with friends.</p>
        <Link href="/friends" className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-(--ante-soft) px-4 font-semibold hover:bg-gray-200">Add friends</Link>
      </section>
    );
  }
  return (
    <section aria-labelledby="friends-title" className="mt-6">
      <div className="flex items-center justify-between gap-3">
        <h2 id="friends-title" className="font-semibold">Friends</h2>
        <Link href="/friends" aria-label="Add friends" className={`${quiet} -mr-2 inline-flex items-center`}>Add</Link>
      </div>
      {you ? <Leaderboard you={you} friends={friends} /> : null}
    </section>
  );
}

/** The "You" page: your results, your friends and your past games. */
export default function DashboardPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { data, setData, loadError, refreshing, load } = useYou();
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);

  async function answerInvite(invite: IncomingGameInviteMetadata, status: "accepted" | "declined") {
    setInviteBusyId(invite.id);
    try {
      const code = await respondToGameInvite(invite.id, status);
      if (status === "declined") return setData((before) => before && { ...before, invites: before.invites.filter((item) => item.id !== invite.id) });
      if (!code) throw new Error("The invitation was accepted, but the room could not be opened. Refresh and try again.");
      router.push(`/game/${code}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not update the invitation.", "error");
    } finally {
      setInviteBusyId(null);
    }
  }

  if (!data) {
    // No stand-in title: the name arrives or the place stays empty.
    return <AccountScreen wide back="/" backLabel="Home" loadError={loadError} onRetry={() => void load()}>{null}</AccountScreen>;
  }

  const { user, profile, stats, history, friends, invites, failed } = data;
  const name = profile?.display_name || user.email?.split("@")[0] || "Player";
  const noGames = stats?.gamesPlayed === 0 && !history.length;
  // A wide window puts the past games beside the rest.
  const beside = history.length > 0;

  return (
    <AccountScreen wide={beside} title={name} back="/" backLabel="Home" loadError={loadError} onRetry={() => void load()}
      action={<Link href="/dashboard/settings" className={`${quiet} inline-flex items-center`}>Settings</Link>}>

      {failed.length ? (
        <div role="status" className="mt-2 rounded-2xl bg-(--ante-soft) px-4 py-3.5">
          <p className="font-semibold">Some parts could not load</p>
          <p className="text-sm text-gray-600">{failed.join(", ")}</p>
          <Button variant="secondary" className="mt-2 bg-white!" loading={refreshing} onClick={() => void load()}>Retry</Button>
        </div>
      ) : null}

      {invites.length ? (
        <section aria-label="Game invitations" className="mt-2 space-y-2">
          {invites.map((invite) => (
            <div key={invite.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-(--ante-soft) px-4 py-3.5">
              <p className="min-w-0">
                <strong className="block text-lg font-semibold">{invite.game.name}</strong>
                <span className="block text-sm text-gray-600">{friendLabel(invite.inviter ?? { display_name: null, username: null })} invited you, {formatMoney(Number(invite.game.buy_in_amount))} buy-in</span>
              </p>
              <span className="flex gap-2">
                <button type="button" className={quiet} disabled={inviteBusyId === invite.id} onClick={() => void answerInvite(invite, "declined")}>No</button>
                <Button loading={inviteBusyId === invite.id} onClick={() => void answerInvite(invite, "accepted")}>Join</Button>
              </span>
            </div>
          ))}
        </section>
      ) : null}

      <div className={beside ? "lg:grid lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-16" : ""}>
      {noGames ? (
        <div className="mt-4 border-b border-(--ante-border)">
          <p className="text-gray-600">No games yet. Finished games land here.</p>
          <AcePeek spot="bottom" pose="sleep" className="ace-lean mr-6 ml-auto" />
        </div>
      ) : stats && stats.gamesPlayed ? <ResultCard stats={stats} /> : null}

      {history.length ? <GameBox title="Past games" games={history} height="[@media(min-height:30em)]:max-h-[22.25rem] lg:[@media(min-height:30em)]:max-h-[30rem]" className="mt-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-2" /> : null}

      {failed.includes("Friends") ? null : (
        <div className="min-w-0">
          <Friends you={stats ? { name, totalPL: stats.totalPL, gamesPlayed: stats.gamesPlayed } : null} friends={friends} />
        </div>
      )}
      </div>
    </AccountScreen>
  );
}
