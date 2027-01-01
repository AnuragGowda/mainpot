"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useUndo } from "@/components/GameRoom/use-undo";
import ScrollList from "@/components/ScrollList";
import UndoBar from "@/components/UndoBar";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { keep, recall } from "@/lib/account-memory";
import { formatSignedMoney } from "@/lib/format";
import { getFriends, nameOf, removeFriend, type FriendItem } from "@/lib/friends";
import { withTimeout } from "@/lib/request-timeout";
import { getFriendsStats } from "@/lib/stats";

/** A friend whose page asked for them to be removed, handed to the leaderboard where it can be undone. */
export const REMOVING = "removing";

type Board = { friends: FriendItem[]; totals: Record<string, number> | null };
const line = "flex min-h-11 w-full flex-wrap items-center gap-3 py-1";

/** You and your friends by total, on the stats page. A friend's row leads to their stats. */
export default function Leaderboard({ userId, you }: { userId: string; you: { name: string; totalPL: number } | null }) {
  const { toast } = useToast();
  const [board, setBoard] = useState(() => recall<Board>("board"));
  useEffect(() => keep("board", board), [board]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [gone, setGone] = useState<string | null>(null);
  const { current: undoable, offer, undo } = useUndo();

  const load = useCallback(async () => {
    try {
      const friends = await withTimeout(getFriends(userId), "Friends took too long.");
      // Without the totals the friends are still listed.
      const totals = await withTimeout(getFriendsStats(friends.map((friend) => friend.profile.id)), "Totals took too long.").catch(() => null);
      setBoard({ friends, totals });
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    // Put off a tick, so that development's double mount does not end the Undo at once.
    const timer = window.setTimeout(() => {
      const leaving = recall<FriendItem>(REMOVING);
      if (!leaving) return;
      keep(REMOVING, undefined);
      setGone(leaving.friendship.id);
      offer({
        message: `Removed ${nameOf(leaving.profile)}`,
        undo: () => setGone(null),
        commit: async () => {
          try {
            await removeFriend(leaving.friendship.id);
            await load();
          } catch (error) {
            toast(error instanceof Error ? error.message : "Something went wrong, try again.", "error");
          }
          setGone(null);
        },
      });
    });
    return () => window.clearTimeout(timer);
  }, [offer, load, toast]);

  const friends = board?.friends.filter((friend) => friend.friendship.id !== gone) ?? [];
  const totals = board?.totals;
  const rows = friends.map(({ profile }) => ({ id: profile.id, name: nameOf(profile), total: totals?.[profile.id] }));
  // First among equals, so a tie does not scroll you out of sight.
  if (totals && you) rows.unshift({ id: userId, name: you.name, total: you.totalPL });
  rows.sort((a, b) => (b.total ?? 0) - (a.total ?? 0));

  return (
    <>
      {friends.length ? (
        // The list takes what the screen has left and scrolls; large text or a short window scrolls the page instead.
        <section aria-labelledby="friends-heading" className="mt-3 [@media(min-height:40em)]:flex [@media(min-height:40em)]:flex-1 [@media(min-height:40em)]:basis-0 [@media(min-height:40em)]:flex-col [@media(min-height:40em)]:min-h-[8.5rem]">
          <h2 id="friends-heading" className="border-b border-(--ante-border) pb-1 font-semibold">Friends</h2>
          {totals ? null : <p className="mt-2 text-sm text-gray-600">Friends’ totals could not load.</p>}
          <ScrollList as="ol" aria-label="Leaderboard" className="[@media(min-height:40em)]:min-h-[6.875rem] [@media(min-height:40em)]:flex-1 [@media(min-height:40em)]:basis-0">
            {rows.map((row) => {
              const cells = (
                <>
                  {/* Equal totals share a place. */}
                  {totals ? <span className="w-6 shrink-0 text-gray-600 tabular-nums">{1 + rows.filter((other) => (other.total ?? 0) > (row.total ?? 0)).length}</span> : null}
                  <strong data-testid="friend-name" className="min-w-0 flex-1 basis-[6em] leading-tight font-semibold"><bdi>{row.name}</bdi>{row.id === userId ? " (you)" : ""}</strong>
                  {row.total === undefined ? null : <span className="ms-auto shrink-0 font-semibold tabular-nums">{formatSignedMoney(row.total)}</span>}
                </>
              );
              return (
                <li key={row.id} className="border-b border-(--ante-border)">
                  {row.id === userId ? <div className={line}>{cells}</div> : (
                    <Link href={`/dashboard/stats/${row.id}`} className={`${line} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ante-accent)`}>{cells}</Link>
                  )}
                </li>
              );
            })}
          </ScrollList>
        </section>
      ) : !board && loadFailed ? (
        <div className="mt-4">
          <p className="text-gray-600">Friends could not load.</p>
          <Button variant="secondary" className="mt-2" onClick={() => void load()}>Retry</Button>
        </div>
      ) : null}
      <UndoBar undoable={undoable} undo={undo} />
    </>
  );
}
