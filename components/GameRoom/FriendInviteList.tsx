"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Avatar from "@/components/ui/Avatar";
import Button from "@/components/ui/Button";
import { withTimeout } from "@/lib/request-timeout";
import { getCurrentUser } from "@/lib/auth-client";
import { getFriends } from "@/lib/friends";
import { friendLabel, inviteFriendToGame } from "@/lib/invites";
import type { Friendship, Profile } from "@/lib/types";

interface FriendInviteListProps {
  gameId: string;
  isHost: boolean;
}

type Friend = { profile: Profile; friendship: Friendship };

export default function FriendInviteList({ gameId, isHost }: FriendInviteListProps) {
  const [friends, setFriends] = useState<Friend[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [friendsLoading, setFriendsLoading] = useState(true);
  const [accountReady, setAccountReady] = useState<boolean | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [notice, setNotice] = useState<{ id: string; message: string } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!isHost) return;
    let cancelled = false;
    setLoadFailed(false);
    setFriendsLoading(true);
    void (async () => {
      const user = await withTimeout(getCurrentUser(), "Could not check your account.");
      const ready = Boolean(user && !user.is_anonymous);
      if (cancelled) return;
      setAccountReady(ready);
      if (ready && user) {
        try {
          const next = await withTimeout(getFriends(user.id), "Saved friends could not load.");
          if (!cancelled) setFriends(next);
        } catch {
          if (!cancelled) setLoadFailed(true);
        }
      }
    })().catch(() => { if (!cancelled) setLoadFailed(true); })
      .finally(() => { if (!cancelled) setFriendsLoading(false); });
    return () => { cancelled = true; };
  }, [isHost, reload]);

  if (!isHost) return null;
  if (loadFailed) return <div className="mt-4 text-center"><p role="alert" className="text-sm text-gray-600">Saved friends could not load.</p><Button className="mt-2" size="sm" variant="secondary" onClick={() => setReload((value) => value + 1)}>Retry friends</Button></div>;
  if (friendsLoading) return <p role="status" className="mt-4 text-center text-sm text-gray-600">Loading saved friends…</p>;
  if (accountReady === null) return null;
  if (!accountReady) {
    return (
      <p className="mt-4 text-center text-xs text-gray-500">
        <Link href="/signin" className="font-semibold text-gray-900 underline underline-offset-2">Sign in</Link> to invite saved friends directly.
      </p>
    );
  }
  if (!friends.length) {
    return (
      <div className="text-center">
        <Link href="/dashboard#add-friends" className="inline-flex min-h-11 items-center px-2 text-xs text-gray-600 underline underline-offset-2 hover:text-gray-950">Add friends</Link>
      </div>
    );
  }

  return (
    <div className="mt-5 border-t border-gray-100 pt-4">
      <h3 className="mb-2 text-sm font-semibold text-gray-950">Saved friends</h3>
      <ul className="divide-y divide-gray-100">
        {friends.map(({ profile }) => {
          const wasSent = sent.has(profile.id);
          return (
            <li key={profile.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="flex min-w-0 flex-[1_1_8rem] items-start gap-2">
                <Avatar profile={profile} size="sm" />
                <div className="min-w-0 self-center wrap-anywhere text-sm font-medium text-gray-950">
                  <bdi>{friendLabel(profile)}</bdi>
                  {profile.display_name && profile.username ? (
                    <p className="text-xs font-normal text-gray-600"><bdi>@{profile.username}</bdi></p>
                  ) : null}
                </div>
              </div>
              <Button
                size="sm"
                variant={wasSent ? "ghost" : "secondary"}
                aria-disabled={wasSent || sending !== null}
                aria-label={`${wasSent ? "Invited" : "Invite"} ${friendLabel(profile)}${profile.display_name && profile.username ? ` (@${profile.username})` : ""}`}
                className="h-auto min-h-11 py-1 aria-disabled:opacity-60"
                onClick={async () => {
                  if (wasSent || inFlight.current) return;
                  inFlight.current = true;
                  setSending(profile.id);
                  setNotice(null);
                  try {
                    await inviteFriendToGame(gameId, profile.id);
                    setSent((current) => new Set(current).add(profile.id));
                    setNotice({ id: profile.id, message: `Invited ${friendLabel(profile)}.` });
                  } catch (error) {
                    setNotice({ id: profile.id, message: error instanceof Error ? error.message : "Could not send invite. Try again." });
                  } finally {
                    setSending(null);
                    inFlight.current = false;
                  }
                }}
              >
                {wasSent ? "Invited" : sending === profile.id ? "Sending…" : "Invite"}
              </Button>
              <p role="status" className="basis-full wrap-anywhere text-xs text-gray-600 empty:absolute">
                {notice?.id === profile.id ? notice.message : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
