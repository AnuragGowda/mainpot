"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { QRCodeSVG } from "qrcode.react";
import Ace from "@/components/Ace";
import { useUndo } from "@/components/GameRoom/use-undo";
import ScrollList from "@/components/ScrollList";
import UndoBar from "@/components/UndoBar";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { keep, recall } from "@/lib/account-memory";
import { copyText } from "@/lib/clipboard";
import {
  acceptFriendRequest,
  addFriend,
  cancelFriendRequest,
  declineFriendRequest,
  getFriends,
  getIncomingRequests,
  getOutgoingRequests,
  getProfileById,
  isUsernameTaken,
  nameOf,
  searchUsers,
  updateProfile,
  type FriendItem,
} from "@/lib/friends";
import { USERNAME_MAX_LENGTH, validateUsername } from "@/lib/name-validation";
import { withTimeout } from "@/lib/request-timeout";
import { getFriendsStats } from "@/lib/stats";
import type { Profile } from "@/lib/types";

type Lists = { friends: FriendItem[]; incoming: FriendItem[]; outgoing: FriendItem[]; totals: Record<string, number> | null };
/** A link to here opens the "Add friends" sheet at once. */
const ADD_HASH = "#add-friends";

const quiet = "min-h-11 rounded-lg px-2 font-semibold text-gray-600 focus-visible:outline-2 focus-visible:outline-(--ante-accent) disabled:opacity-50";
const row = "flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-(--ante-border) py-1";

function Who({ profile, detail }: { profile: Profile; detail?: string }) {
  const line = detail ?? (profile.username ? `@${profile.username}` : null);
  return (
    <span className="min-w-0 flex-[1_1_8rem]">
      <strong data-testid="friend-name" className="block leading-tight font-semibold"><bdi>{nameOf(profile)}</bdi></strong>
      {line ? <span className="block text-sm text-gray-600">{line}</span> : null}
    </span>
  );
}

const ORDINALS: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" };
const ordinals = new Intl.PluralRules("en-US", { type: "ordinal" });

/** Your place among your friends' totals: "2nd", or "Tied 1st". */
function standing(yours: number, theirs: number[]) {
  const place = 1 + theirs.filter((total) => total > yours).length;
  return `${theirs.includes(yours) ? "Tied " : ""}${place}${ORDINALS[ordinals.select(place)]}`;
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
  const failed = (error: unknown) => setNotice(error instanceof Error ? error.message : "Something went wrong, try again.");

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
export default function Friends({ userId, profile, total, onProfile }: {
  userId: string;
  profile: Profile | null;
  /** Your own total, null when it could not be read. */
  total: number | null;
  onProfile: (profile: Profile | null) => void;
}) {
  const { toast } = useToast();
  // What was loaded last time shows at once and is refreshed in place.
  const [lists, setLists] = useState(() => recall<Lists>("friends"));
  useEffect(() => keep("friends", lists), [lists]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const { current: undoable, offer, undo } = useUndo();

  const load = useCallback(async () => {
    try {
      const mine = getFriends(userId);
      const [friends, incoming, outgoing, totals] = await withTimeout(Promise.all([
        mine, getIncomingRequests(userId), getOutgoingRequests(userId), mine.then((items) => getFriendsStats(items.map((item) => item.profile.id))).catch(() => null),
      ]), "Friends took too long.");
      setLists({ friends, incoming, outgoing, totals });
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
      toast("Friend added", "quiet");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Something went wrong, try again.", "error");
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
          toast(error instanceof Error ? error.message : "Something went wrong, try again.", "error");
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
  const { totals } = lists;
  const addButton = (
    <button type="button" aria-haspopup="dialog" onClick={() => {
      setAdding(true);
      // The link needs the username, so a profile that did not load is asked for again.
      if (!profile) void getProfileById(userId).then(onProfile, () => {});
    }}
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
          {/* Requests scroll in a box of their own, so they never push the page past one phone screen. */}
          <ScrollList className="max-lg:[@media(min-height:40em)]:max-h-[7rem]">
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
          {mine.length ? (
            <Link href="/dashboard/stats" className="flex min-h-[52px] items-center justify-between gap-3 border-b border-(--ante-border) py-1 font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ante-accent)">
              Leaderboard
              {totals && total !== null ? <span className="ml-auto font-normal text-gray-600">{standing(total, mine.map((item) => totals[item.profile.id] ?? 0))}</span> : null}
              <ChevronRight aria-hidden className="size-5 shrink-0 text-gray-600" />
            </Link>
          ) : null}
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
          </ScrollList>
          <div>{addButton}</div>
        </>
      )}

      <UndoBar undoable={undoable} undo={undo} />

      {adding ? (
        <AddFriendsSheet userId={userId} profile={profile} lists={lists} onProfile={onProfile} onChange={load}
          // Someone may have asked while the code was on screen.
          onClose={() => { setAdding(false); void load(); }} />
      ) : null}
    </section>
  );
}
