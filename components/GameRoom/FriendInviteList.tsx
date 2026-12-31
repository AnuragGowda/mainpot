"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { withTimeout } from "@/lib/request-timeout";
import { getCurrentUser } from "@/lib/auth-client";
import { getFriends } from "@/lib/friends";
import { friendLabel, inviteFriendToGame } from "@/lib/invites";
import type { Profile } from "@/lib/types";
import PickList from "./PickList";

/** From this many friends up there is a search field. */
const SEARCH_FROM = 6;

export default function FriendInviteList({ gameId, sent, onSent }: { gameId: string; sent: ReadonlySet<string>; onSent: (id: string) => void }) {
  const [friends, setFriends] = useState<Profile[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    void (async () => {
      const user = await withTimeout(getCurrentUser(), "Could not check your account.");
      if (cancelled) return;
      if (!user || user.is_anonymous) { setSignedOut(true); return; }
      const next = await withTimeout(getFriends(user.id), "Friends could not load.");
      if (!cancelled) setFriends(next.map((friend) => friend.profile));
    })().catch(() => { if (!cancelled) setLoadFailed(true); });
    return () => { cancelled = true; };
  }, [reload]);

  async function invite(profile: Profile) {
    if (sent.has(profile.id) || inFlight.current) return;
    inFlight.current = true;
    setSending(profile.id);
    setNotice("");
    setError("");
    try {
      await inviteFriendToGame(gameId, profile.id);
      onSent(profile.id);
      setNotice(`Invited ${friendLabel(profile)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send invite. Try again.");
    } finally {
      setSending(null);
      inFlight.current = false;
    }
  }

  if (loadFailed) return <div className="mt-3 text-center"><p role="alert" className="text-sm text-gray-600">Friends could not load.</p><Button className="mt-2" size="sm" variant="secondary" onClick={() => setReload((value) => value + 1)}>Retry friends</Button></div>;
  if (signedOut) {
    return (
      <p className="mt-3 text-center text-sm text-gray-600">
        <Link href="/signin" className="inline-flex min-h-11 items-center font-semibold text-gray-900 underline underline-offset-2">Sign in</Link> to invite friends.
      </p>
    );
  }
  if (!friends) return <p role="status" className="mt-3 text-center text-sm text-gray-600">Loading friends…</p>;
  const addFriends = (
    <Link href="/dashboard#add-friends" className="flex min-h-11 items-center justify-center text-sm text-gray-600 underline underline-offset-2">Add friends</Link>
  );
  if (!friends.length) return <div className="mt-2">{addFriends}</div>;

  // Usernames tell apart friends who share a name.
  const labels = friends.map(friendLabel);
  const wanted = query.trim().toLowerCase();
  const rows = friends
    .filter((profile) => `${friendLabel(profile)} ${profile.username ?? ""}`.toLowerCase().includes(wanted))
    .map((profile) => {
      const name = friendLabel(profile);
      const username = profile.display_name && labels.indexOf(name) !== labels.lastIndexOf(name) ? `@${profile.username}` : null;
      const done = sent.has(profile.id);
      return {
        profile,
        key: profile.id,
        name,
        sub: username,
        label: `${done ? "Invited" : "Invite"} ${name}${username ? ` (${username})` : ""}`,
        action: done ? "Invited" : sending === profile.id ? "Sending…" : "Invite",
        inert: done || sending !== null,
      };
    });

  return (
    <PickList rows={rows} onPick={(picked) => void invite(picked.profile)} search={friends.length < SEARCH_FROM ? undefined : { label: "Search friends", placeholder: "Search friends", value: query, onChange: setQuery }}>
      {error ? <p role="alert" className="mt-1 text-sm text-red-700">{error}</p> : null}
      <p role="status" className="sr-only">{notice}</p>
      <div className="border-t border-gray-100">{addFriends}</div>
    </PickList>
  );
}
