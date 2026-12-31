"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import AcePeek from "@/components/AcePeek";
import PageHeader from "@/components/PageHeader";
import ProfitLine from "@/components/ProfitLine";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { forgetAccount, keep, keepFor, recall } from "@/lib/account-memory";
import { linkSessionToUser } from "@/lib/accounts";
import { cancelAccountDeletion, exportMyAccountData, getAccountDeletionRequest, requestAccountDeletion } from "@/lib/account-data";
import type { AccountDeletionRequest } from "@/lib/account-data";
import { getCurrentUser, signOutUser } from "@/lib/auth-client";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { getProfileById, isUsernameTaken, updateProfile } from "@/lib/friends";
import { friendLabel, getIncomingGameInvites, respondToGameInvite, type IncomingGameInviteMetadata } from "@/lib/invites";
import {
  PLAYER_NAME_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  validateDisplayName,
  validateUsername,
} from "@/lib/name-validation";
import { SUPPORT_EMAIL } from "@/lib/product";
import { withTimeout } from "@/lib/request-timeout";
import { computeUserStats, getFriendsStats, getPlayedGames } from "@/lib/stats";
import { getPastGames } from "@/lib/use-resumable-games";
import type { FriendStats, GameHistory, Profile, UserStats } from "@/lib/types";

/** Past games render this many at a time as the list is scrolled. */
const GAMES_STEP = 10;

const quiet = "min-h-11 rounded-lg px-2 font-semibold text-gray-600 focus-visible:outline-2 focus-visible:outline-(--ante-accent) disabled:opacity-50";
const row = "flex min-h-12 w-full items-center justify-between gap-3 border-t border-(--ante-border) py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ante-accent)";

const games = (count: number) => `${count} ${count === 1 ? "game" : "games"}`;

/** The one card: the result so far. The rest is behind it. */
function ResultCard({ stats, onOpen }: { stats: UserStats; onOpen: () => void }) {
  const { totalPL, moneyIn, gamesPlayed } = stats;
  const percent = moneyIn ? Math.round((totalPL / moneyIn) * 100) : null;
  return (
    <section aria-label="Your results" className="flex flex-col">
      <AcePeek spot="bottom" pose={totalPL > 0 ? "glad" : totalPL < 0 ? "worry" : "neutral"} className="mr-5 self-end" />
      <button type="button" aria-haspopup="dialog" onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-2xl bg-(--ante-accent) py-3 pr-3 pl-4 text-left text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)">
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-white/85">Your total</span>
          <strong className="block text-[min(2.125rem,11vw)] leading-tight font-semibold tracking-tight whitespace-nowrap tabular-nums">{formatSignedMoney(totalPL)}</strong>
          <span className="block text-sm text-white/85">
            {games(gamesPlayed)}{percent === null || moneyIn === null ? null : `, ${percent < 0 ? "−" : ""}${Math.abs(percent)}% return on ${formatMoney(moneyIn)} in`}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-6 shrink-0" />
      </button>
    </section>
  );
}

function StatsSheet({ stats, onClose }: { stats: UserStats; onClose: () => void }) {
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
    <Sheet title="Your stats" full onClose={onClose}>
      {stats.running.length > 1 ? <ProfitLine points={stats.running} /> : null}
      <dl className="mt-3">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 border-t border-(--ante-border) py-2">
            <dt className="text-gray-600">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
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
        <li key={row.id} className="flex min-h-[52px] flex-wrap items-center gap-3 border-t border-(--ante-border) py-1">
          {/* Equal totals share a place. */}
          <span className="w-6 shrink-0 text-gray-600 tabular-nums">{1 + rows.filter((other) => other.totalPL > row.totalPL).length}</span>
          <span className="min-w-0 flex-1 basis-[6em]">
            <strong className="block leading-tight font-semibold"><bdi>{row.name}</bdi>{row.you ? " (you)" : ""}</strong>
            <span className="block text-sm text-gray-600">{games(row.gamesPlayed)}</span>
          </span>
          <span className="ms-auto shrink-0 font-semibold tabular-nums">{formatSignedMoney(row.totalPL)}</span>
        </li>
      ))}
    </ol>
  );
}

function PastGame({ game }: { game: GameHistory }) {
  return (
    <li>
      <Link href={`/game/${game.gameCode}`} className={`${row} min-h-[62px]!`}>
        <span className="min-w-0">
          {/* One line in the box, so every row is as tall and the last shows by half. */}
          <strong className="block text-lg font-semibold [@media(min-height:30em)]:truncate">{game.gameName}</strong>
          <span className="block text-sm text-gray-600">
            {game.date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(game.date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) })}, {game.playerCount} {game.playerCount === 1 ? "player" : "players"}
          </span>
        </span>
        <span className="shrink-0 font-semibold tabular-nums">{formatSignedMoney(game.netResult)}</span>
      </Link>
    </li>
  );
}

/** About five games tall, the rest behind a scroll. A short screen, or large text, shows them all. */
function PastGames({ history }: { history: GameHistory[] }) {
  // How far the list was read, for coming back from a game.
  const [shown, setShown] = useState(() => recall<{ shown: number }>("past-games")?.shown ?? GAMES_STEP);
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => { list.current!.scrollTop = recall<{ top: number }>("past-games")?.top ?? 0; }, []);
  useEffect(() => {
    if (!end.current) return;
    const boxed = getComputedStyle(list.current!).overflowY === "auto";
    // Watching again after each step loads on while the end is still in sight.
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setShown((count) => count + GAMES_STEP);
    }, { root: boxed ? list.current : null, rootMargin: "0px 0px 200px" });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [shown, history.length]);
  return (
    <section aria-labelledby="history-title" className="mt-4">
      <h2 id="history-title" className="border-b border-(--ante-border) pb-1 font-semibold">Past games</h2>
      {/* Tabbing onto the last row drawn draws the next ones before the key is pressed again. */}
      <ul ref={list} className="border-b border-(--ante-border) [&>li:first-child>a]:border-t-0 [@media(min-height:30em)]:max-h-[22.25rem] [@media(min-height:30em)]:overflow-y-auto"
        onClick={() => keep("past-games", { shown, top: list.current!.scrollTop })}
        onFocus={(event) => { if (event.target.parentElement?.nextElementSibling === end.current) setShown((count) => count + GAMES_STEP); }}>
        {history.slice(0, shown).map((game) => <PastGame key={game.gameId} game={game} />)}
        {shown < history.length ? <li ref={end} aria-hidden className="h-px" /> : null}
      </ul>
    </section>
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

function AccountSheet({ userId, profile, unknown, onSaved, onClose }: {
  userId: string;
  profile: Profile | null;
  unknown: boolean;
  onSaved: (profile: Profile | null) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    display_name: profile?.display_name ?? "",
    username: profile?.username ?? "",
  });
  const [errors, setErrors] = useState<{ displayName?: string; username?: string; save?: string }>({});
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const username = form.username.trim().replace(/^@/, "").toLowerCase();
    const fail = (next: typeof errors, field: string) => {
      setErrors(next);
      document.getElementById(field)?.focus();
    };
    const displayName = validateDisplayName(form.display_name);
    if (displayName) return fail({ displayName }, "profile-display-name");
    const usernameError = validateUsername(username);
    if (usernameError) return fail({ username: usernameError }, "profile-username");
    setErrors({});
    setSaving(true);
    try {
      if (username && (await isUsernameTaken(username, userId))) return fail({ username: "That username is already taken." }, "profile-username");
      onSaved(await updateProfile(userId, {
        display_name: form.display_name.trim(),
        username: username || null,
      }));
    } catch (error) {
      setErrors({ save: error instanceof Error ? error.message : "Could not save your profile." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet title="Account" busy={saving} onClose={onClose}>
      {unknown ? <p className="mt-3 text-gray-600">Your profile could not load. Close this and retry.</p> : (
      <form onSubmit={save} noValidate className="mt-3 space-y-4">
        <Input id="profile-display-name" data-autofocus label="Name" hint="What people see at the table." autoComplete="name" value={form.display_name} error={errors.displayName} maxLength={PLAYER_NAME_MAX_LENGTH} onChange={(event) => setForm({ ...form, display_name: event.target.value })} />
        <Input id="profile-username" label="Username" prefix="@" value={form.username} error={errors.username} hint="Friends use this to add you." maxLength={USERNAME_MAX_LENGTH} autoCapitalize="none" spellCheck={false} onChange={(event) => setForm({ ...form, username: event.target.value.replace(/^@/, "") })} />
        {errors.save ? <p role="alert" className="text-sm text-red-700">{errors.save}</p> : null}
        <Button type="submit" fullWidth loading={saving} className="mt-1! h-auto! min-h-[54px] py-2">Save</Button>
      </form>
      )}
    </Sheet>
  );
}

function ExportSheet({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);

  async function download() {
    setExporting(true);
    try {
      const data = await exportMyAccountData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `mainpot-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      onClose();
      toast("Your data export is downloading.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't export your data.", "error");
    } finally {
      setExporting(false);
    }
  }

  return (
    <Sheet title="Export my data" busy={exporting} onClose={onClose}>
      <p className="mt-3 text-gray-600">A file with your profile, hosted games, results, friends, invitations and feedback.</p>
      <p className="mt-3 text-gray-600">Buy-in, cash-out and payment records are not in it. It holds personal details, so keep it private.</p>
      <Button fullWidth loading={exporting} onClick={() => void download()} className="mt-5 h-auto! min-h-[54px] py-2">Download</Button>
    </Sheet>
  );
}

function DeleteSheet({ request, unknown, onChange, onClose }: {
  request: AccountDeletionRequest | null;
  unknown: boolean;
  onChange: (request: AccountDeletionRequest | null) => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const open = request?.status === "pending" || request?.status === "processing";

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    try {
      await action();
      onChange(await getAccountDeletionRequest());
    } catch (error) {
      toast(error instanceof Error ? error.message : failure, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Delete account" busy={busy} onClose={onClose}>
      {unknown ? <p className="mt-3 text-gray-600">Your deletion request could not load. Close this and retry.</p> : (
        <>
          <p className="mt-3 text-gray-600">A person deletes your account within 30 days and emails you. Until then you can cancel here.</p>
          {request ? (
            <p role="status" className="mt-3">
              Your deletion request is <strong>{request.status}</strong>, made on {new Date(request.requested_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.
            </p>
          ) : null}
          {request?.status === "pending" ? (
            <Button variant="secondary" fullWidth loading={busy} className="mt-5 h-auto! min-h-[54px] py-2"
              onClick={() => void run(cancelAccountDeletion, "Could not cancel deletion.")}>Cancel deletion request</Button>
          ) : null}
          {!open && request?.status !== "completed" ? (
            <Button variant="danger" fullWidth loading={busy} className="mt-5 h-auto! min-h-[54px] py-2"
              onClick={() => void run(requestAccountDeletion, "Couldn't request deletion.")}>Request deletion</Button>
          ) : null}
        </>
      )}
      <p className="mt-3 text-sm text-gray-600">Questions: <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
    </Sheet>
  );
}

interface Loaded {
  user: User;
  profile: Profile | null;
  stats: UserStats | null;
  history: GameHistory[];
  friends: FriendStats[];
  invites: IncomingGameInviteMetadata[];
  deletion: AccountDeletionRequest | null;
  failed: string[];
}

/** The "You" page: your results, your friends and your past games. */
export default function DashboardPage() {
  const router = useRouter();
  const { toast } = useToast();
  // What was loaded last time shows at once and is refreshed in place.
  const [data, setData] = useState(() => recall<Loaded>("you"));
  useEffect(() => keep("you", data), [data]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<"account" | "stats" | "export" | "delete" | null>(null);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const loadGeneration = useRef(0);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setRefreshing(true);
    setLoadError(null);
    try {
      const currentUser = await withTimeout(getCurrentUser(), "Sign-in is taking too long. Check your connection and retry.");
      if (generation !== loadGeneration.current) return;
      if (!currentUser || currentUser.is_anonymous) {
        forgetAccount();
        setData(undefined);
        router.replace("/signin?next=/dashboard");
        return;
      }
      keepFor(currentUser.id);
      const missing: string[] = [];
      await withTimeout(linkSessionToUser(currentUser.id), "Account linking is taking too long.")
        .catch(() => { missing.push("Games from this device"); });
      const sections = ["Profile", "Results", "Past games", "Friends", "Invitations", "Deletion request"];
      const results = await Promise.allSettled([
        getProfileById(currentUser.id), getPlayedGames(currentUser.id), getPastGames(currentUser.id),
        getFriendsStats(currentUser.id), getIncomingGameInvites(), getAccountDeletionRequest(),
      ].map((work, index) => withTimeout<unknown>(work, `${sections[index]} took too long.`)));
      if (generation !== loadGeneration.current) return;
      // A part that fails keeps what was shown before.
      const read = <T,>(index: number, before: T): T => {
        const result = results[index];
        if (result.status === "fulfilled") return result.value as T;
        missing.push(sections[index]);
        return before;
      };
      const played = read<Parameters<typeof computeUserStats>[0] | null>(1, null);
      const fresh = {
        profile: read<Profile | null | undefined>(0, undefined),
        history: read<GameHistory[] | undefined>(2, undefined),
        friends: read<FriendStats[] | undefined>(3, undefined),
        invites: read<IncomingGameInviteMetadata[] | undefined>(4, undefined),
        deletion: read<AccountDeletionRequest | null | undefined>(5, undefined),
      };
      setData((before) => ({
        user: currentUser,
        profile: fresh.profile === undefined ? before?.profile ?? null : fresh.profile,
        stats: played ? computeUserStats(played) : before?.stats ?? null,
        history: fresh.history ?? before?.history ?? [],
        friends: fresh.friends ?? before?.friends ?? [],
        invites: fresh.invites ?? before?.invites ?? [],
        deletion: fresh.deletion === undefined ? before?.deletion ?? null : fresh.deletion,
        failed: missing,
      }));
    } catch (error) {
      if (generation === loadGeneration.current) setLoadError(error instanceof Error ? error.message : "Could not load your page.");
    } finally {
      if (generation === loadGeneration.current) setRefreshing(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
    return () => { loadGeneration.current += 1; };
  }, [load]);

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

  async function signOut() {
    setSigningOut(true);
    try {
      await signOutUser();
      // Replace the document so this page's pending auth check cannot redirect elsewhere.
      window.location.replace("/");
    } catch {
      toast("Could not sign out. Check your connection and try again.", "error");
      setSigningOut(false);
    }
  }

  const shell = "mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] wrap-anywhere focus:outline-none";

  if (!data) {
    return (
      <main id="main-content" tabIndex={-1} className={shell}>
        {/* No stand-in title: the name arrives or the place stays empty. */}
        <PageHeader title={"\u00a0"} back="/" backLabel="Home" />
        {loadError ? (
          <>
            <p role="alert" className="mt-3 text-gray-600">{loadError}</p>
            <Button className="mt-4 self-start" onClick={() => void load()}>Retry</Button>
          </>
        ) : <div className="mt-2 h-32 animate-pulse rounded-2xl bg-(--ante-soft)" />}
      </main>
    );
  }

  const { user, profile, stats, history, friends, invites, deletion, failed } = data;
  const name = profile?.display_name || user.email?.split("@")[0] || "Player";
  const noGames = stats?.gamesPlayed === 0 && !history.length;

  return (
    <main id="main-content" tabIndex={-1} className={shell}>
      <PageHeader title={name} back="/" backLabel="Home" action={(
        <button type="button" className={quiet} onClick={() => setSheet("account")}>Edit</button>
      )} />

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

      {noGames ? (
        <div className="mt-4 border-b border-(--ante-border)">
          <p className="text-gray-600">No games yet. Finished games land here.</p>
          <AcePeek spot="bottom" pose="sleep" className="ace-lean mr-6 ml-auto" />
        </div>
      ) : stats && stats.gamesPlayed ? <ResultCard stats={stats} onOpen={() => setSheet("stats")} /> : null}

      {history.length ? <PastGames history={history} /> : null}

      {failed.includes("Friends") ? null : (
        <Friends you={stats ? { name, totalPL: stats.totalPL, gamesPlayed: stats.gamesPlayed } : null} friends={friends} />
      )}

      <ul aria-label="Account" className="mt-10 text-gray-600">
        {/* The app stores require a way to the privacy policy from inside the app. */}
        <li><Link href="/privacy" className={row}>Privacy</Link></li>
        <li><button type="button" className={row} onClick={() => setSheet("export")}>Export my data</button></li>
        <li><button type="button" className={row} onClick={() => setSheet("delete")}>Delete account</button></li>
        <li><button type="button" className={row} disabled={signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out…" : "Sign out"}</button></li>
      </ul>

      {sheet === "account" ? (
        <AccountSheet userId={user.id} profile={profile} unknown={failed.includes("Profile")} onClose={() => setSheet(null)}
          onSaved={(next) => { setData((before) => before && { ...before, profile: next }); setSheet(null); toast("Profile saved", "success"); }} />
      ) : null}
      {sheet === "stats" && stats ? <StatsSheet stats={stats} onClose={() => setSheet(null)} /> : null}
      {sheet === "export" ? <ExportSheet onClose={() => setSheet(null)} /> : null}
      {sheet === "delete" ? <DeleteSheet request={deletion} unknown={failed.includes("Deletion request")} onChange={(next) => setData((before) => before && { ...before, deletion: next })} onClose={() => setSheet(null)} /> : null}
    </main>
  );
}
