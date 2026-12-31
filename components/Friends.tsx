"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import Ace from "@/components/Ace";
import { useUndo } from "@/components/GameRoom/use-undo";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { keep, recall } from "@/lib/account-memory";
import { copyText } from "@/lib/clipboard";
import { formatSignedMoney } from "@/lib/format";
import {
  acceptFriendRequest,
  addFriend,
  cancelFriendRequest,
  declineFriendRequest,
  getFriends,
  getIncomingRequests,
  getOutgoingRequests,
  isUsernameTaken,
  removeFriend,
  searchUsers,
  updateProfile,
} from "@/lib/friends";
import { USERNAME_MAX_LENGTH, validateUsername } from "@/lib/name-validation";
import { withTimeout } from "@/lib/request-timeout";
import { getFriendsStats } from "@/lib/stats";
import type { Friendship, FriendStats, Profile } from "@/lib/types";

type FriendItem = { friendship: Friendship; profile: Profile };
type Lists = { friends: FriendItem[]; incoming: FriendItem[]; outgoing: FriendItem[]; stats: FriendStats[] };
type Standing = { name: string; totalPL: number; gamesPlayed: number };

/** Rows of the leaderboard before "Show all". */
const FIRST = 4;
/** A link to here opens the "Add friends" sheet at once. */
const ADD_HASH = "#add-friends";

const quiet = "min-h-11 rounded-lg px-2 font-semibold text-gray-600 focus-visible:outline-2 focus-visible:outline-(--ante-accent) disabled:opacity-50";
const row = "flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-(--ante-border) py-1";

const nameOf = (profile: Profile) => profile.display_name || profile.username || "Player";
const games = (count: number) => `${count} ${count === 1 ? "game" : "games"}`;

function Who({ profile, detail }: { profile: Profile; detail?: string }) {
  const line = detail ?? (profile.username ? `@${profile.username}` : null);
  return (
    <span className="min-w-0 flex-[1_1_8rem]">
      <strong data-testid="friend-name" className="block leading-tight font-semibold"><bdi>{nameOf(profile)}</bdi></strong>
      {line ? <span className="block text-sm text-gray-600">{line}</span> : null}
    </span>
  );
}

function Leaderboard({ you, friends, onFriend }: { you: Standing | null; friends: (Standing & { id: string })[]; onFriend: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const own = you && { ...you, id: "you" };
  const rows = [...(own ? [own] : []), ...friends].sort((a, b) => b.totalPL - a.totalPL);
  const top = rows.slice(0, FIRST);
  const first = !own || top.includes(own) ? top : [...rows.slice(0, FIRST - 1), own];
  return (
    <>
      <ol aria-label="Leaderboard">
        {(all ? rows : first).map((player) => {
          const cells = (
            <>
              {/* Equal totals share a place. */}
              <span className="w-6 shrink-0 text-gray-600 tabular-nums">{1 + rows.filter((other) => other.totalPL > player.totalPL).length}</span>
              <span className="min-w-0 flex-1 basis-[6em]">
                <strong data-testid="friend-name" className="block leading-tight font-semibold"><bdi>{player.name}</bdi>{player === own ? " (you)" : ""}</strong>
                <span className="block text-sm text-gray-600">{games(player.gamesPlayed)}</span>
              </span>
              <span className="ms-auto shrink-0 font-semibold tabular-nums">{formatSignedMoney(player.totalPL)}</span>
            </>
          );
          const line = "flex min-h-[52px] w-full flex-wrap items-center gap-3 py-1 text-left";
          return (
            <li key={player.id} className="border-b border-(--ante-border) first:border-t-0">
              {player === own ? <div className={line}>{cells}</div> : (
                <button type="button" aria-haspopup="dialog" onClick={() => onFriend(player.id)}
                  className={`${line} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ante-accent)`}>{cells}</button>
              )}
            </li>
          );
        })}
      </ol>
      {rows.length > FIRST ? (
        <button type="button" className={`${quiet} -ml-2`} aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>
      ) : null}
    </>
  );
}

/** A QR code and link of your own for someone beside or away from you, then a search. */
function AddFriendsSheet({ userId, profile, lists, onProfile, onChange, onClose }: {
  userId: string;
  profile: Profile | null;
  lists: Lists;
  onProfile: (profile: Profile | null) => void;
  onChange: () => Promise<void>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Profile[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [usernameError, setUsernameError] = useState<string>();
  // A toast would sit under the sheet, so it answers for itself.
  const [notice, setNotice] = useState("");
  const latest = useRef(0);
  const url = profile?.username ? `${window.location.origin}/friends?find=${encodeURIComponent(profile.username)}` : null;
  const failed = (error: unknown) => setNotice(error instanceof Error ? error.message : "Something went wrong.");

  async function pickUsername(event: FormEvent) {
    event.preventDefault();
    const wanted = username.trim().toLowerCase();
    const problem = wanted ? validateUsername(wanted) : "Pick a username.";
    if (problem) return setUsernameError(problem);
    setUsernameError(undefined);
    setBusy("username");
    try {
      if (await isUsernameTaken(wanted, userId)) return setUsernameError("That username is already taken.");
      onProfile(await updateProfile(userId, { username: wanted }));
    } catch (error) {
      failed(error);
    } finally {
      setBusy(null);
    }
  }

  async function sendLink() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Add me on Mainpot", url: url! });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await copyText(url!);
      setNotice("Link copied.");
    } catch {
      setNotice("Couldn't share the link.");
    }
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    const wanted = query.trim().replace(/^@/, "");
    if (!wanted) return;
    const request = ++latest.current;
    setSearching(true);
    setNotice("");
    try {
      const matches = await searchUsers(wanted);
      if (request === latest.current) setResults(matches.filter((match) => match.id !== userId));
    } catch (error) {
      if (request === latest.current) failed(error);
    } finally {
      if (request === latest.current) setSearching(false);
    }
  }

  async function add(match: Profile) {
    setBusy(match.id);
    setNotice("");
    try {
      await addFriend(userId, match.id);
      await onChange();
    } catch (error) {
      failed(error);
    } finally {
      setBusy(null);
    }
  }

  const has = (items: FriendItem[], id: string) => items.some((item) => item.profile.id === id);

  return (
    <Sheet title="Add friends" onClose={onClose}>
      {url ? (
        <>
          <div className="mx-auto mt-2 w-fit">
            <QRCodeSVG value={url} title="QR code of your friend link" size={232} level="M" marginSize={2} bgColor="#ffffff" fgColor="#1d1a19" />
          </div>
          <p className="mb-3 text-center text-gray-600">Scan it with a phone camera.</p>
          <Button fullWidth className="h-auto! min-h-[50px] py-2" onClick={() => void sendLink()}>Send your link</Button>
        </>
      ) : profile ? (
        <form onSubmit={pickUsername} noValidate className="mt-3 flex flex-wrap items-start gap-2 [&>div]:min-w-0 [&>div]:flex-[1_1_12rem]">
          <Input label="Pick a username" prefix="@" hint="Your link and QR code use it." value={username} error={usernameError} maxLength={USERNAME_MAX_LENGTH} autoCapitalize="none" spellCheck={false}
            onChange={(event) => setUsername(event.target.value.replace(/^@/, ""))} />
          <Button type="submit" className="mt-7" loading={busy === "username"}>Save</Button>
        </form>
      ) : <p className="mt-3 text-gray-600">Your link could not load. Close this and try again.</p>}

      <form onSubmit={search} className="mt-5 flex items-end gap-2 [&>div]:min-w-0 [&>div]:flex-1">
        <Input label="Or find by username" value={query} autoCapitalize="none" spellCheck={false}
          onChange={(event) => { latest.current += 1; setQuery(event.target.value); setResults(null); setSearching(false); }} />
        <Button type="submit" variant="secondary" loading={searching}>Search</Button>
      </form>
      <p role="status" className="text-sm text-gray-600 not-empty:mt-2">{notice || (results?.length === 0 ? "No player found. Guests need an account first." : "")}</p>
      {results?.length ? (
        <ul aria-label="Search results" className="mt-2">
          {results.map((match) => (
            <li key={match.id} className={row}>
              <Who profile={match} />
              {has(lists.friends, match.id) ? <span className="text-gray-600">Friends</span>
                : has(lists.outgoing, match.id) ? <span className="text-gray-600">Sent</span>
                : <Button variant="secondary" loading={busy === match.id} onClick={() => void add(match)}>{has(lists.incoming, match.id) ? "Accept" : "Add"}</Button>}
            </li>
          ))}
        </ul>
      ) : null}
    </Sheet>
  );
}

/** Everything about friends on the You page. */
export default function Friends({ userId, profile, you, onProfile }: {
  userId: string;
  profile: Profile | null;
  you: Standing | null;
  onProfile: (profile: Profile | null) => void;
}) {
  const { toast } = useToast();
  // What was loaded last time shows at once and is refreshed in place.
  const [lists, setLists] = useState(() => recall<Lists>("friends"));
  useEffect(() => keep("friends", lists), [lists]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const { current: undoable, offer, undo } = useUndo();

  const load = useCallback(async () => {
    try {
      const [friends, incoming, outgoing, stats] = await withTimeout(Promise.all([
        getFriends(userId), getIncomingRequests(userId), getOutgoingRequests(userId), getFriendsStats(userId),
      ]), "Friends took too long.");
      setLists({ friends, incoming, outgoing, stats });
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [userId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (window.location.hash !== ADD_HASH) return;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    setAdding(true);
  }, []);

  async function accept(id: string) {
    setBusyId(id);
    try {
      await acceptFriendRequest(id);
      await load();
      toast("Friend added", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Something went wrong.", "error");
    } finally {
      setBusyId(null);
    }
  }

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
          await load();
        } catch (error) {
          toast(error instanceof Error ? error.message : "Something went wrong.", "error");
        }
        show();
      },
    });
  }

  if (!lists) {
    return loadFailed ? (
      <section aria-label="Friends" className="mt-8">
        <p className="text-gray-600">Friends could not load.</p>
        <Button variant="secondary" className="mt-2" onClick={() => void load()}>Retry</Button>
      </section>
    ) : <div className="mt-8 h-24 animate-pulse rounded-2xl bg-(--ante-soft)" />;
  }

  const shown = (items: FriendItem[]) => items.filter(({ friendship }) => !gone.has(friendship.id));
  const mine = shown(lists.friends);
  const incoming = shown(lists.incoming);
  const outgoing = shown(lists.outgoing);
  const empty = !mine.length && !incoming.length && !outgoing.length;
  const board = mine.map(({ profile: friend }) => {
    const stats = lists.stats.find((item) => item.userId === friend.id);
    return { id: friend.id, name: nameOf(friend), totalPL: stats?.totalPL ?? 0, gamesPlayed: stats?.gamesPlayed ?? 0 };
  });
  const open = mine.find((item) => item.profile.id === openId);
  const addButton = (
    <button type="button" aria-haspopup="dialog" onClick={() => setAdding(true)}
      className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-(--ante-soft) px-4 font-semibold hover:bg-gray-200 focus-visible:outline-2 focus-visible:outline-(--ante-accent)">Add friends</button>
  );
  // He stands on the line under him.
  const ace = <Ace pose="glad" className="h-[87px] w-[76px] shrink-0" />;

  return (
    <section aria-label="Friends" className="mt-4">
      {empty ? (
        <div className="flex items-end justify-between gap-3 border-b border-(--ante-border)">
          <div className="min-w-0 pb-3">
            <p className="text-gray-600">See how you compare with friends.</p>
            {addButton}
          </div>
          {ace}
        </div>
      ) : (
        <>
          <div className="flex items-end justify-between gap-3 border-b border-(--ante-border)">
            <h2 className="min-w-0 pb-1 font-semibold">Friends</h2>
            {ace}
          </div>
          {incoming.length ? (
            <ul aria-label="Friend requests">
              {incoming.map(({ friendship, profile: other }) => (
                <li key={friendship.id} className={`${row} border-t-0! border-b py-2!`}>
                  <Who profile={other} detail="Wants to be friends" />
                  <span className="flex gap-2">
                    <button type="button" className={quiet} disabled={busyId === friendship.id} onClick={() => later(friendship.id, `Said no to ${nameOf(other)}`, () => declineFriendRequest(friendship.id))}>No</button>
                    <Button loading={busyId === friendship.id} onClick={() => void accept(friendship.id)}>Accept</Button>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {mine.length ? <Leaderboard you={you} friends={board} onFriend={setOpenId} /> : null}
          {outgoing.length ? (
            <ul aria-label="Waiting requests">
              {outgoing.map(({ friendship, profile: other }) => (
                <li key={friendship.id} className={`${row} border-t-0! border-b text-gray-600`}>
                  <Who profile={other} detail="Waiting for an answer" />
                  <button type="button" className={`${quiet} -mr-2`} aria-label={`Cancel friend request to ${nameOf(other)}`}
                    onClick={() => later(friendship.id, "Request canceled", () => cancelFriendRequest(friendship.id))}>Cancel</button>
                </li>
              ))}
            </ul>
          ) : null}
          <div>{addButton}</div>
        </>
      )}

      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-0 z-10 mx-auto w-full max-w-md px-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        {undoable ? (
          <div className="pointer-events-auto flex min-h-[50px] items-center justify-between gap-3 rounded-xl bg-gray-950 pr-1.5 pl-4 text-white">
            <span className="min-w-0">{undoable.message}</span>
            <button type="button" onClick={() => void undo()} className="min-h-11 shrink-0 rounded-lg px-3 font-bold focus-visible:outline-2 focus-visible:outline-white">Undo</button>
          </div>
        ) : null}
      </div>

      {adding ? (
        <AddFriendsSheet userId={userId} profile={profile} lists={lists} onProfile={onProfile} onChange={load}
          // Someone may have asked while the code was on screen.
          onClose={() => { setAdding(false); void load(); }} />
      ) : null}
      {open ? (
        <Sheet title={nameOf(open.profile)} onClose={() => setOpenId(null)}>
          {open.profile.username ? <p className="mt-1 text-gray-600">@{open.profile.username}</p> : null}
          <Button variant="danger" fullWidth className="mt-4 h-auto! min-h-[54px] py-2" onClick={() => {
            setOpenId(null);
            later(open.friendship.id, `Removed ${nameOf(open.profile)}`, () => removeFriend(open.friendship.id));
          }}>Remove friend</Button>
        </Sheet>
      ) : null}
    </section>
  );
}
