"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import PageHeader from "@/components/PageHeader";
import { useUndo } from "@/components/GameRoom/use-undo";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { getCurrentUser } from "@/lib/auth-client";
import { copyText } from "@/lib/clipboard";
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  getFriends,
  getFriendshipBetween,
  getIncomingRequests,
  getOutgoingRequests,
  getProfileById,
  removeFriend,
  searchUsers,
  sendFriendRequest,
} from "@/lib/friends";
import type { Friendship, Profile } from "@/lib/types";

type FriendItem = { friendship: Friendship; profile: Profile };

const quiet = "min-h-11 rounded-lg px-2 font-semibold text-gray-600 focus-visible:outline-2 focus-visible:outline-(--ante-accent) disabled:opacity-50";
const row = "flex min-h-[62px] flex-wrap items-center justify-between gap-3 border-t border-(--ante-border) py-2";

const nameOf = (profile: Profile) => profile.display_name || profile.username || "Player";

function Who({ profile, detail }: { profile: Profile; detail?: string }) {
  const username = profile.username ? `@${profile.username}` : null;
  return (
    <span className="min-w-0 flex-[1_1_8rem] text-left">
      <strong data-testid="friend-name" className="block text-lg font-semibold"><bdi>{nameOf(profile)}</bdi></strong>
      {detail ?? username ? <span className="block text-sm text-gray-600">{detail ?? username}</span> : null}
    </span>
  );
}

export default function FriendsPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [incoming, setIncoming] = useState<FriendItem[]>([]);
  const [outgoing, setOutgoing] = useState<FriendItem[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [submittedQuery, setSubmittedQuery] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<FriendItem | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const searchRequest = useRef(0);
  const { current: undoable, offer, undo } = useUndo();

  const refresh = useCallback(async (id: string) => {
    const [nextFriends, nextIncoming, nextOutgoing] = await Promise.all([
      getFriends(id),
      getIncomingRequests(id),
      getOutgoingRequests(id),
    ]);
    setFriends(nextFriends);
    setIncoming(nextIncoming);
    setOutgoing(nextOutgoing);
  }, []);

  const runSearch = useCallback(async (value: string, self: string) => {
    const submitted = value.trim().replace(/^@/, "");
    if (!submitted) return;
    const request = ++searchRequest.current;
    setSearching(true);
    setSearchError(null);
    setSubmittedQuery(submitted);
    try {
      const matches = await searchUsers(submitted);
      if (request !== searchRequest.current) return;
      setResults(matches.filter((profile) => profile.id !== self));
    } catch (error) {
      if (request !== searchRequest.current) return;
      setResults([]);
      setSearchError(error instanceof Error ? error.message : "Search failed.");
    } finally {
      if (request === searchRequest.current) setSearching(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      // A link a friend sent carries their username.
      const find = new URLSearchParams(window.location.search).get("find");
      const user = await getCurrentUser();
      if (!user || user.is_anonymous) {
        router.replace(`/signin?next=${encodeURIComponent(find ? `/friends?find=${encodeURIComponent(find)}` : "/friends")}`);
        return;
      }
      setUserId(user.id);
      void getProfileById(user.id).then((profile) => setUsername(profile?.username ?? null)).catch(() => undefined);
      await refresh(user.id);
      if (find) {
        setQuery(find);
        void runSearch(find, user.id);
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load friends.");
    } finally {
      setLoading(false);
    }
  }, [refresh, router, runSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (userId) void runSearch(query, userId);
  }

  function changeQuery(value: string) {
    searchRequest.current += 1;
    setQuery(value);
    setResults([]);
    setSubmittedQuery(null);
    setSearchError(null);
    setSearching(false);
  }

  async function act(id: string, action: () => Promise<string>) {
    if (!userId) return;
    setBusyId(id);
    try {
      const done = await action();
      await refresh(userId);
      toast(done, "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Something went wrong.", "error");
    } finally {
      setBusyId(null);
    }
  }

  const add = (profile: Profile) => act(profile.id, async () => {
    const existing = await getFriendshipBetween(userId!, profile.id);
    if (existing?.status === "pending" && existing.addressee_id === userId) {
      await acceptFriendRequest(existing.id);
      return `${nameOf(profile)} is now a friend`;
    }
    if (existing?.status === "pending") return "Friend request already sent.";
    if (existing?.status === "accepted") return "You are already friends.";
    await sendFriendRequest(profile.id);
    return "Friend request sent";
  });

  /** Takes the row away now and writes only once Undo has passed. */
  function later(id: string, message: string, action: () => Promise<void>) {
    const show = () => setGone((current) => new Set([...current].filter((item) => item !== id)));
    setGone((current) => new Set(current).add(id));
    offer({
      message,
      undo: show,
      commit: async () => {
        try {
          await action();
          await refresh(userId!);
        } catch (error) {
          toast(error instanceof Error ? error.message : "Something went wrong.", "error");
        }
        show();
      },
    });
  }

  async function sendLink() {
    const url = `${window.location.origin}/friends?find=${encodeURIComponent(username!)}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Add me on Mainpot", url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await copyText(url);
      toast("Link copied", "success");
    } catch {
      toast("Couldn't share the link.", "error");
    }
  }

  const shell = "mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-5 wrap-anywhere focus:outline-none";
  const header = <PageHeader title="Friends" back="/dashboard" backLabel="Back to you" />;

  if (loading || loadError || !userId) {
    return (
      <main id="main-content" tabIndex={-1} className={shell}>
        {header}
        {loadError ? (
          <>
            <p role="alert" className="mt-3 text-gray-600">{loadError}</p>
            <Button className="mt-4 self-start" onClick={() => void load()}>Retry</Button>
          </>
        ) : <div className="mt-2 h-32 animate-pulse rounded-2xl bg-(--ante-soft)" />}
      </main>
    );
  }

  const shown = (items: FriendItem[]) => items.filter(({ friendship }) => !gone.has(friendship.id));
  const mine = shown(friends);
  const requests = shown(incoming);
  const sent = shown(outgoing);

  return (
    <main id="main-content" tabIndex={-1} className={shell}>
      {header}

      <form onSubmit={handleSearch} className="mt-2 flex flex-wrap items-end gap-2 [&>div]:min-w-0 [&>div]:flex-[1_1_12rem]">
        <Input label="Find a player by username" value={query} autoCapitalize="none" spellCheck={false} onChange={(event) => changeQuery(event.target.value)} />
        <Button type="submit" variant="secondary" loading={searching}>Search</Button>
      </form>
      {username ? (
        <button type="button" className={`${quiet} self-start underline underline-offset-4`} onClick={() => void sendLink()}>Send your link</button>
      ) : null}

      {searchError ? (
        <div className="mt-3">
          <p role="alert" className="text-sm text-red-700">{searchError}</p>
          <Button variant="secondary" className="mt-2" onClick={() => void runSearch(submittedQuery ?? query, userId)}>Retry search</Button>
        </div>
      ) : results.length ? (
        <ul aria-label="Search results" className="mt-2">
          {results.map((profile) => (
            <li key={profile.id} className={row}>
              <Who profile={profile} />
              <Button variant="secondary" loading={busyId === profile.id} onClick={() => void add(profile)}>Add friend</Button>
            </li>
          ))}
        </ul>
      ) : submittedQuery && !searching ? <p className="mt-3 text-gray-600">No player found. Guests need an account first.</p> : null}

      {requests.length ? (
        <section aria-labelledby="requests-title" className="mt-6">
          <h2 id="requests-title" className="mb-2 font-semibold">Requests</h2>
          <ul>
            {requests.map(({ friendship, profile }) => (
              <li key={friendship.id} className={row}>
                <Who profile={profile} />
                <span className="flex gap-2">
                  <button type="button" className={quiet} disabled={busyId === friendship.id} onClick={() => later(friendship.id, `Said no to ${nameOf(profile)}`, () => declineFriendRequest(friendship.id))}>No</button>
                  <Button loading={busyId === friendship.id} onClick={() => void act(friendship.id, async () => { await acceptFriendRequest(friendship.id); return "Friend added"; })}>Accept</Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="players-title" className="mt-6">
        <h2 id="players-title" className="mb-2 font-semibold">Your friends</h2>
        {mine.length ? (
          <ul>
            {mine.map((item) => (
              <li key={item.friendship.id} className="border-t border-(--ante-border)">
                <button type="button" aria-haspopup="dialog" onClick={() => setRemoving(item)}
                  className="flex min-h-[62px] w-full items-center py-2 focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
                  <Who profile={item.profile} />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-gray-600">No friends yet. Search for someone you play with.</p>}
      </section>

      {sent.length ? (
        <section aria-labelledby="sent-title" className="mt-6">
          <h2 id="sent-title" className="mb-2 font-semibold">Sent</h2>
          <ul>
            {sent.map(({ friendship, profile }) => (
              <li key={friendship.id} className={row}>
                <Who profile={profile} detail="Waiting for an answer" />
                <button type="button" className={quiet} aria-label={`Cancel friend request to ${nameOf(profile)}`}
                  onClick={() => later(friendship.id, "Request canceled", () => cancelFriendRequest(friendship.id))}>Cancel</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div role="status" className="sticky bottom-0 mt-auto bg-white pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        {undoable ? (
          <div className="flex min-h-[50px] items-center justify-between gap-3 rounded-xl bg-gray-950 pr-1.5 pl-4 text-white">
            <span className="min-w-0">{undoable.message}</span>
            <button type="button" onClick={() => void undo()} className="min-h-11 shrink-0 rounded-lg px-3 font-bold focus-visible:outline-2 focus-visible:outline-white">Undo</button>
          </div>
        ) : null}
      </div>

      {removing ? (
        <Sheet title={nameOf(removing.profile)} onClose={() => setRemoving(null)}>
          {removing.profile.username ? <p className="mt-1 text-gray-600">@{removing.profile.username}</p> : null}
          <Button variant="dangerOutline" fullWidth className="mt-4 h-auto! min-h-[54px] py-2" onClick={() => {
            const { friendship, profile } = removing;
            setRemoving(null);
            later(friendship.id, `Removed ${nameOf(profile)}`, () => removeFriend(friendship.id));
          }}>Remove friend</Button>
        </Sheet>
      ) : null}
    </main>
  );
}
