"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import AcePeek from "@/components/AcePeek";
import PageHeader from "@/components/PageHeader";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { linkSessionToUser } from "@/lib/accounts";
import { cancelAccountDeletion, exportMyAccountData, getAccountDeletionRequest, requestAccountDeletion } from "@/lib/account-data";
import type { AccountDeletionRequest } from "@/lib/account-data";
import { getCurrentUser, signOutUser } from "@/lib/auth-client";
import { formatMoney } from "@/lib/format";
import { getProfileById, isUsernameTaken, updateProfile } from "@/lib/friends";
import { withinOpenWindow } from "@/lib/game-open";
import { friendLabel, getIncomingGameInvites, respondToGameInvite, type IncomingGameInviteMetadata } from "@/lib/invites";
import {
  normalizeZelleContact,
  PLAYER_NAME_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  validateDisplayName,
  validateUsername,
  validateZelleContact,
} from "@/lib/name-validation";
import { SUPPORT_EMAIL } from "@/lib/product";
import { withTimeout } from "@/lib/request-timeout";
import { computeUserStats, getFriendsStats, getPlayedGames, getRecentPaymentProgress, getUserGames } from "@/lib/stats";
import type { FriendStats, GameHistory, Profile, UserStats } from "@/lib/types";

const PAST_GAMES_SHOWN = 5;

const quiet = "min-h-11 rounded-lg px-2 font-semibold text-gray-600 focus-visible:outline-2 focus-visible:outline-(--ante-accent) disabled:opacity-50";
const smallLink = `${quiet} text-sm underline underline-offset-4`;

const signed = (net: number) => `${net > 0 ? "+" : net < 0 ? "−" : ""}${formatMoney(Math.abs(net))}`;
const games = (count: number) => `${count} ${count === 1 ? "game" : "games"}`;

/** The line under a past game that can still be paid. */
function canStillBePaid({ date, paymentProgress }: GameHistory) {
  return withinOpenWindow(date) && paymentProgress !== "none" && paymentProgress?.total !== 0;
}

function paymentLabel(progress: GameHistory["paymentProgress"]) {
  if (progress === undefined) return "Checking payments…";
  if (!progress || progress === "none") return "Payment status unavailable";
  return `${progress.markedSent}/${progress.total} ${progress.total === 1 ? "payment" : "payments"} marked sent`;
}

function Results({ stats }: { stats: UserStats }) {
  const { totalPL, moneyIn } = stats;
  const percent = moneyIn > 0 ? Math.round((totalPL / moneyIn) * 100) : null;
  const rows: [string, string][] = [
    ["Games", String(stats.gamesPlayed)],
    ["Winning nights", `${stats.winningNights} of ${stats.gamesPlayed}`],
    ...(stats.bestNight > 0 ? [["Best night", signed(stats.bestNight)] as [string, string]] : []),
    ...(stats.timed ? [
      ["Time played", `${stats.timed.hours} ${stats.timed.hours === 1 ? "hour" : "hours"}`] as [string, string],
      ["Per hour", signed(Math.round(stats.timed.perHour))] as [string, string],
    ] : []),
  ];
  return (
    <section aria-label="Your results" className="mt-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-2xl bg-(--ante-soft) px-4 py-3.5">
        <span>{totalPL > 0 ? "You’re up" : totalPL < 0 ? "You’re down" : "You’re even"}</span>
        <strong className="text-[2.125rem] leading-tight font-semibold tracking-tight tabular-nums">{formatMoney(Math.abs(totalPL))}</strong>
        {percent === null ? null : (
          <span className="w-full text-sm text-gray-600">{percent < 0 ? "−" : ""}{Math.abs(percent)}% return on {formatMoney(moneyIn)} in</span>
        )}
      </div>
      <dl className="mt-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 border-b border-(--ante-border) py-2">
            <dt className="text-gray-600">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Leaderboard({ you, friends }: { you: { name: string; totalPL: number; gamesPlayed: number }; friends: FriendStats[] }) {
  const rows = [
    { id: "you", name: you.name, you: true, totalPL: you.totalPL, gamesPlayed: you.gamesPlayed },
    ...friends.map((friend) => ({ id: friend.userId, name: friend.displayName || friend.username || "Player", you: false, totalPL: friend.totalPL, gamesPlayed: friend.gamesPlayed })),
  ].sort((a, b) => b.totalPL - a.totalPL);
  return (
    <ol>
      {rows.map((row) => (
        <li key={row.id} className="flex min-h-[62px] items-center gap-3 border-t border-(--ante-border) py-2">
          {/* Equal totals share a place. */}
          <span className="w-6 shrink-0 text-gray-600 tabular-nums">{1 + rows.filter((other) => other.totalPL > row.totalPL).length}</span>
          <span className="min-w-0 flex-1">
            <strong className="block text-lg font-semibold"><bdi>{row.name}</bdi>{row.you ? " (you)" : ""}</strong>
            <span className="block text-sm text-gray-600">{games(row.gamesPlayed)}</span>
          </span>
          <span className="font-semibold tabular-nums">{signed(row.totalPL)}</span>
        </li>
      ))}
    </ol>
  );
}

function PastGame({ game, onRetry }: { game: GameHistory; onRetry: () => void }) {
  return (
    <li className="border-t border-(--ante-border)">
      <Link href={`/game/${game.gameCode}`} className="flex min-h-[62px] items-center justify-between gap-3 py-2">
        <span className="min-w-0">
          <strong className="block text-lg font-semibold">{game.gameName}</strong>
          <span className="block text-sm text-gray-600">
            {game.date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(game.date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) })}, {game.playerCount} {game.playerCount === 1 ? "player" : "players"}
          </span>
        </span>
        <span className="font-semibold tabular-nums">{signed(game.netResult)}</span>
      </Link>
      {canStillBePaid(game) ? (
        <div role="group" aria-label={`Payment status for ${game.gameName}`} tabIndex={-1} className="flex flex-wrap items-center gap-x-2 text-sm text-gray-600">
          <div aria-live="polite">
            {game.paymentProgress ? (
              <Link href={`/game/${game.gameCode}#payment-ledger`} aria-label={`${paymentLabel(game.paymentProgress)} · ${game.gameName}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
                {paymentLabel(game.paymentProgress)}
              </Link>
            ) : <span className="inline-flex min-h-11 items-center">{paymentLabel(game.paymentProgress)}</span>}
          </div>
          {game.paymentProgress === null ? (
            <button type="button" className={smallLink} aria-label={`Retry payment check for ${game.gameName}`}
              onClick={(event) => { event.currentTarget.parentElement?.focus(); onRetry(); }}>Retry</button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function ProfileSheet({ userId, profile, onSaved, onClose }: {
  userId: string;
  profile: Profile | null;
  onSaved: (profile: Profile | null) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    display_name: profile?.display_name ?? "",
    username: profile?.username ?? "",
    venmo_handle: profile?.venmo_handle ?? "",
    zelle_handle: profile?.zelle_handle ?? "",
  });
  const [errors, setErrors] = useState<{ displayName?: string; username?: string; zelle?: string; save?: string }>({});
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
    const zelle = validateZelleContact(form.zelle_handle);
    if (zelle) return fail({ zelle }, "profile-zelle");
    setErrors({});
    setSaving(true);
    try {
      if (username && (await isUsernameTaken(username, userId))) return fail({ username: "That username is already taken." }, "profile-username");
      onSaved(await updateProfile(userId, {
        display_name: form.display_name.trim(),
        username: username || null,
        venmo_handle: form.venmo_handle.trim(),
        zelle_handle: normalizeZelleContact(form.zelle_handle),
      }));
    } catch (error) {
      setErrors({ save: error instanceof Error ? error.message : "Could not save your profile." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet title="Edit profile" busy={saving} onClose={onClose}>
      <form onSubmit={save} noValidate className="mt-2 space-y-4">
        <Input id="profile-display-name" data-autofocus label="Name" autoComplete="name" value={form.display_name} error={errors.displayName} maxLength={PLAYER_NAME_MAX_LENGTH} onChange={(event) => setForm({ ...form, display_name: event.target.value })} />
        <Input id="profile-username" label="Username" prefix="@" value={form.username} error={errors.username} hint="So friends can find you" maxLength={USERNAME_MAX_LENGTH} autoCapitalize="none" spellCheck={false} onChange={(event) => setForm({ ...form, username: event.target.value.replace(/^@/, "") })} />
        <div className="pt-2">
          <h3 className="font-semibold">How people pay you</h3>
          <p className="text-sm text-gray-600">Shown to people who owe you</p>
        </div>
        <Input label="Venmo" prefix="@" value={form.venmo_handle} autoCapitalize="none" spellCheck={false} onChange={(event) => setForm({ ...form, venmo_handle: event.target.value.replace(/^@/, "") })} />
        <Input id="profile-zelle" label="Zelle" placeholder="Email or U.S. mobile number" value={form.zelle_handle} error={errors.zelle} autoCapitalize="none" spellCheck={false} onChange={(event) => setForm({ ...form, zelle_handle: event.target.value })} />
        {errors.save ? <p role="alert" className="text-sm text-red-700">{errors.save}</p> : null}
        <Button type="submit" fullWidth loading={saving} className="h-auto! min-h-[54px] py-2">Save</Button>
      </form>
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
      <p className="mt-1 text-gray-600">A file with your profile, hosted games, results, friends, invitations and feedback.</p>
      <p className="mt-2 text-gray-600">Buy-in, cash-out and payment records are not in it. It holds personal details, so keep it private.</p>
      <Button fullWidth loading={exporting} onClick={() => void download()} className="mt-4 h-auto! min-h-[54px] py-2">Download</Button>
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
      {unknown ? <p className="mt-1 text-gray-600">Your deletion request could not load. Close this and retry.</p> : (
        <>
          <p className="mt-1 text-gray-600">A person deletes your account within 30 days and emails you. Until then you can cancel here.</p>
          {request ? (
            <p role="status" className="mt-3">
              Your deletion request is <strong>{request.status}</strong>, made on {new Date(request.requested_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.
            </p>
          ) : null}
          {request?.status === "pending" ? (
            <Button variant="secondary" fullWidth loading={busy} className="mt-4 h-auto! min-h-[54px] py-2"
              onClick={() => void run(cancelAccountDeletion, "Could not cancel deletion.")}>Cancel deletion request</Button>
          ) : null}
          {!open && request?.status !== "completed" ? (
            <Button variant="danger" fullWidth loading={busy} className="mt-4 h-auto! min-h-[54px] py-2"
              onClick={() => void run(requestAccountDeletion, "Couldn't request deletion.")}>Request deletion</Button>
          ) : null}
        </>
      )}
      <p className="mt-3 text-sm text-gray-600">Questions: <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
    </Sheet>
  );
}

/** The "You" page: your results, your friends and your past games. */
export default function DashboardPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [history, setHistory] = useState<GameHistory[]>([]);
  const [friends, setFriends] = useState<FriendStats[]>([]);
  const [invites, setInvites] = useState<IncomingGameInviteMetadata[]>([]);
  const [deletion, setDeletion] = useState<AccountDeletionRequest | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<"profile" | "export" | "delete" | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const loadGeneration = useRef(0);
  const loadedOnce = useRef(false);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    if (loadedOnce.current) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      const currentUser = await withTimeout(getCurrentUser(), "Sign-in is taking too long. Check your connection and retry.");
      if (generation !== loadGeneration.current) return;
      if (!currentUser || currentUser.is_anonymous) {
        router.replace("/signin?next=/dashboard");
        return;
      }
      setUser(currentUser);
      const missing: string[] = [];
      await withTimeout(linkSessionToUser(currentUser.id), "Account linking is taking too long.")
        .catch(() => { missing.push("Games from this device"); });
      const sections = ["Profile", "Results", "Past games", "Friends", "Invitations", "Deletion request"];
      const results = await Promise.allSettled([
        getProfileById(currentUser.id), getPlayedGames(currentUser.id), getUserGames(currentUser.id, 1000),
        getFriendsStats(currentUser.id), getIncomingGameInvites(), getAccountDeletionRequest(),
      ].map((work, index) => withTimeout<unknown>(work, `${sections[index]} took too long.`)));
      if (generation !== loadGeneration.current) return;
      const read = <T,>(index: number, fallback: T): T => {
        const result = results[index];
        if (result.status === "fulfilled") return result.value as T;
        missing.push(sections[index]);
        return fallback;
      };
      setProfile(read<Profile | null>(0, null));
      const played = read<Parameters<typeof computeUserStats>[0] | null>(1, null);
      setStats(played ? computeUserStats(played) : null);
      setHistory(read<GameHistory[]>(2, []));
      setFriends(read<FriendStats[]>(3, []));
      setInvites(read<IncomingGameInviteMetadata[]>(4, []));
      setDeletion(read<AccountDeletionRequest | null>(5, null));
      setFailed(missing);
      loadedOnce.current = true;
    } catch (error) {
      if (generation === loadGeneration.current) setLoadError(error instanceof Error ? error.message : "Could not load your page.");
    } finally {
      if (generation === loadGeneration.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [router]);

  useEffect(() => {
    void load();
    return () => { loadGeneration.current += 1; };
  }, [load]);

  // Let the history render before checking any payment plans.
  useEffect(() => {
    const pending = history.filter((game) => game.paymentProgress === undefined && withinOpenWindow(game.date));
    if (!pending.length) return;
    const controller = new AbortController();
    void withTimeout(getRecentPaymentProgress(pending, controller.signal), "Payment check timed out.", 6_000)
      .catch(() => null)
      .then((progress) => {
        if (controller.signal.aborted) return;
        setHistory((current) => current !== history ? current : current.map((game) =>
          pending.includes(game)
            ? { ...game, paymentProgress: progress?.has(game.gameId) ? progress.get(game.gameId) ?? "none" : null }
            : game
        ));
      });
    return () => controller.abort();
  }, [history]);

  async function answerInvite(invite: IncomingGameInviteMetadata, status: "accepted" | "declined") {
    setInviteBusyId(invite.id);
    try {
      const code = await respondToGameInvite(invite.id, status);
      if (status === "declined") return setInvites((items) => items.filter((item) => item.id !== invite.id));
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
      const outcome = await signOutUser();
      // Replace the document so this page's pending auth check cannot redirect elsewhere.
      window.location.replace(outcome === "local-only" ? "/signin?signout=unconfirmed" : "/");
    } catch {
      toast("Could not sign out. Check your connection and try again.", "error");
      setSigningOut(false);
    }
  }

  const shell = "mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-5 wrap-anywhere focus:outline-none";

  if (loading || loadError || !user) {
    return (
      <main id="main-content" tabIndex={-1} className={shell}>
        <PageHeader title="You" back="/" backLabel="Home" />
        {loadError ? (
          <>
            <p role="alert" className="mt-3 text-gray-600">{loadError}</p>
            <Button className="mt-4 self-start" onClick={() => void load()}>Retry</Button>
          </>
        ) : <div className="mt-2 h-32 animate-pulse rounded-2xl bg-(--ante-soft)" />}
      </main>
    );
  }

  const name = profile?.display_name || user.email?.split("@")[0] || "Player";
  const noGames = stats?.gamesPlayed === 0 && !history.length;

  return (
    <main id="main-content" tabIndex={-1} className={shell}>
      <PageHeader title={name} back="/" backLabel="Home" action={(
        <button type="button" className={quiet} disabled={refreshing || failed.includes("Profile")} onClick={() => setSheet("profile")}>Edit</button>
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
        <div className="mt-4 text-center">
          <p className="text-gray-600">No games yet. Finished games land here.</p>
          <AcePeek spot="lie" pose="sleep" className="mx-auto mt-3" />
        </div>
      ) : stats && stats.gamesPlayed ? <Results stats={stats} /> : null}

      {failed.includes("Friends") ? null : (
        <section aria-labelledby="friends-title" className="mt-6">
          <h2 id="friends-title" className="mb-2 font-semibold">Friends</h2>
          {friends.length && stats ? <Leaderboard you={{ name, totalPL: stats.totalPL, gamesPlayed: stats.gamesPlayed }} friends={friends} /> : null}
          <Link href="/friends" className="flex min-h-11 items-center justify-center rounded-xl bg-(--ante-soft) font-semibold">Add friends</Link>
        </section>
      )}

      {history.length ? (
        <section aria-labelledby="history-title" className="mt-6">
          <h2 id="history-title" className="mb-2 font-semibold">Past games</h2>
          <ul>
            {(showAll ? history : history.slice(0, PAST_GAMES_SHOWN)).map((game) => (
              <PastGame key={game.gameId} game={game} onRetry={() => setHistory((current) => current.map((row) =>
                row.gameId === game.gameId ? { ...row, paymentProgress: undefined } : row
              ))} />
            ))}
          </ul>
          {history.length > PAST_GAMES_SHOWN ? (
            <button type="button" aria-expanded={showAll} className={`${smallLink} w-full border-t border-(--ante-border)`} onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer" : "See all"}
            </button>
          ) : null}
        </section>
      ) : null}

      <div className="mt-auto flex flex-wrap justify-center gap-x-3 pt-8 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <button type="button" className={smallLink} onClick={() => setSheet("export")}>Export my data</button>
        <button type="button" className={smallLink} onClick={() => setSheet("delete")}>Delete account</button>
        {/* The app stores require a way to the privacy policy from inside the app. */}
        <Link href="/privacy" className={`${smallLink} inline-flex items-center`}>Privacy</Link>
        <button type="button" className={smallLink} disabled={signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out…" : "Sign out"}</button>
      </div>

      {sheet === "profile" ? (
        <ProfileSheet userId={user.id} profile={profile} onClose={() => setSheet(null)}
          onSaved={(next) => { setProfile(next); setSheet(null); toast("Profile saved", "success"); }} />
      ) : null}
      {sheet === "export" ? <ExportSheet onClose={() => setSheet(null)} /> : null}
      {sheet === "delete" ? <DeleteSheet request={deletion} unknown={failed.includes("Deletion request")} onChange={setDeletion} onClose={() => setSheet(null)} /> : null}
    </main>
  );
}
