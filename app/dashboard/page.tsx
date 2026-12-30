"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { ArrowRight, X } from "lucide-react";
import ConfirmButton from "@/components/GameRoom/ConfirmButton";
import AcePeek from "@/components/AcePeek";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import resumeStyles from "@/components/public-paper.module.css";
import { withTimeout } from "@/lib/request-timeout";
import { navigateToFreshAppPage } from "@/lib/navigation";
import Avatar from "@/components/ui/Avatar";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { linkSessionToUser } from "@/lib/accounts";
import { cancelAccountDeletion, exportMyAccountData, getAccountDeletionRequest, requestAccountDeletion } from "@/lib/account-data";
import { getCurrentUser } from "@/lib/auth-client";
import { formatCurrency, formatSignedNet } from "@/lib/format";
import { getProfileById, isUsernameTaken, updateProfile } from "@/lib/friends";
import { withinOpenWindow } from "@/lib/game-open";
import { computeUserStats, getFriendsStats, getRecentPaymentProgress, getUnfinishedGames, getUserGames } from "@/lib/stats";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import { friendLabel, getIncomingGameInvites, respondToGameInvite, type IncomingGameInviteMetadata } from "@/lib/invites";
import { SUPPORT_EMAIL } from "@/lib/product";
import type { AccountDeletionRequest } from "@/lib/account-data";
import type { FriendStats, Game, GameHistory, Profile, UserStats } from "@/lib/types";
import {
  PLAYER_NAME_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  validateDisplayName,
  validateUsername,
  normalizeZelleContact,
  validateZelleContact,
} from "@/lib/name-validation";

const historyAction = "inline-flex min-h-[44px] min-w-[44px] items-center rounded-sm py-1 text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)";

const emptyStats: UserStats = {
  gamesPlayed: 0,
  totalPL: 0,
  avgPL: 0,
  biggestWin: 0,
  biggestLoss: 0,
  winRate: 0,
};

async function getDashboardStats(userId: string): Promise<UserStats> {
  const supabase = getBrowserSupabase();
  if (!supabase) return emptyStats;

  const { count, data, error } = await supabase
    .from("game_participants")
    .select("net_result", { count: "exact" })
    .eq("user_id", userId);
  if (error) throw new Error(`Failed to load user stats: ${error.message}`);

  // The history shows up to eight games. An account total requires every result.
  if (!data || data.length !== count) return emptyStats;
  const nets = data.map(({ net_result }) => net_result == null ? NaN : Number(net_result));
  return nets.every(Number.isFinite) ? computeUserStats(nets) : emptyStats;
}

function LoadingDashboard() {
  return (
    <div className="mx-auto max-w-[608px] px-[16px] py-10 sm:max-w-[624px] sm:px-[24px]">
      <div className="h-16 animate-pulse rounded-lg bg-(--ante-brand-tint)" />
      <div className="mt-8 h-48 animate-pulse border-y border-(--ante-border) bg-(--ante-surface)" />
    </div>
  );
}

function resultClass(value: number) {
  if (value > 0) return "text-emerald-700";
  if (value < 0) return "text-red-800";
  return "text-gray-700";
}

/** A closed game says nothing about payments. */
const showsPayments = (game: GameHistory) => withinOpenWindow(game.date) && game.paymentProgress !== "none";

function paymentLabel(progress: Exclude<GameHistory["paymentProgress"], "none">) {
  if (progress === undefined) return "Checking payments…";
  if (progress === null) return "Payment status unavailable";
  if (progress.total === 0) return "No transfers required";
  return `${progress.markedSent}/${progress.total} ${progress.total === 1 ? "payment" : "payments"} marked sent`;
}

export default function DashboardPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<UserStats>(emptyStats);
  const [games, setGames] = useState<GameHistory[]>([]);
  const [friendStats, setFriendStats] = useState<FriendStats[]>([]);
  const [gameInvites, setGameInvites] = useState<IncomingGameInviteMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sectionErrors, setSectionErrors] = useState<Record<string, string>>({});
  const [unfinishedGames, setUnfinishedGames] = useState<Game[]>([]);
  const loadGeneration = useRef(0);
  const loadedOnce = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const [saving, setSaving] = useState(false);
  const [profileErrors, setProfileErrors] = useState<{ displayName?: string; username?: string; zelle?: string; save?: string }>({});
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletionRequest, setDeletionRequest] = useState<AccountDeletionRequest | null>(null);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [form, setForm] = useState({
    display_name: "",
    username: "",
    venmo_handle: "",
    zelle_handle: "",
    bio: "",
  });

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
      const warnings: Record<string, string> = {};
      try {
        await withTimeout(linkSessionToUser(currentUser.id), "Account linking is taking too long.");
      } catch {
        warnings["Account linking"] = "Some games from this device could not be linked. Retry to reconnect them.";
      }
      const sections = ["Profile", "Statistics", "Recent games", "Friends", "Invitations", "Deletion status", "Unfinished games"];
      const results = await Promise.allSettled([
        getProfileById(currentUser.id), getDashboardStats(currentUser.id), getUserGames(currentUser.id, 8),
        getFriendsStats(currentUser.id), getIncomingGameInvites(), getAccountDeletionRequest(),
        getUnfinishedGames(currentUser.id),
      ].map((work, index) => withTimeout<unknown>(work, `${sections[index]} is taking too long. Check your connection and retry.`)));
      if (generation !== loadGeneration.current) return;
      const read = <T,>(index: number, fallback: T): T => {
        const result = results[index];
        if (result.status === "fulfilled") return result.value as T;
        warnings[sections[index]] = `${sections[index]} could not load. Retry to refresh this section.`;
        return fallback;
      };
      const nextProfile = read<Profile | null>(0, null);
      setProfile(nextProfile);
      setStats(read(1, emptyStats));
      setGames(read<GameHistory[]>(2, []));
      setFriendStats(read<FriendStats[]>(3, []));
      setGameInvites(read<IncomingGameInviteMetadata[]>(4, []));
      setDeletionRequest(read<AccountDeletionRequest | null>(5, null));
      setUnfinishedGames(read<Game[]>(6, []));
      setSectionErrors(warnings);
      loadedOnce.current = true;
      setForm({
        display_name: nextProfile?.display_name ?? "", username: nextProfile?.username ?? "",
        venmo_handle: nextProfile?.venmo_handle ?? "", zelle_handle: nextProfile?.zelle_handle ?? "",
        bio: nextProfile?.bio ?? "",
      });
    } catch (error) {
      if (generation === loadGeneration.current) setLoadError(error instanceof Error ? error.message : "Could not load your dashboard.");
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

  // Let the account and history render before checking any payment plans.
  useEffect(() => {
    const pending = games.filter((game) => game.paymentProgress === undefined && withinOpenWindow(game.date));
    if (!pending.length) return;
    const controller = new AbortController();
    void withTimeout(getRecentPaymentProgress(pending, controller.signal), "Payment check timed out.", 6_000)
      .catch(() => null)
      .then((progress) => {
        if (controller.signal.aborted) return;
        setGames((current) => current !== games ? current : current.map((game) =>
          game.paymentProgress === undefined && pending.includes(game)
            ? { ...game, paymentProgress: progress?.has(game.gameId) ? progress.get(game.gameId) ?? "none" : null }
            : game
        ));
      });
    return () => controller.abort();
  }, [games]);

  useEffect(() => {
    if (editing) document.getElementById("profile-display-name")?.focus();
    else if (wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const username = form.username.trim().replace(/^@/, "").toLowerCase();
    setProfileErrors({});
    const displayNameError = validateDisplayName(form.display_name);
    if (displayNameError) {
      setProfileErrors({ displayName: displayNameError });
      document.getElementById("profile-display-name")?.focus();
      return;
    }
    const usernameError = validateUsername(username);
    if (usernameError) {
      setProfileErrors({ username: usernameError });
      document.getElementById("profile-username")?.focus();
      return;
    }
    const zelleError = validateZelleContact(form.zelle_handle);
    if (zelleError) {
      setProfileErrors({ zelle: zelleError });
      document.getElementById("profile-zelle")?.focus();
      return;
    }
    setSaving(true);
    try {
      if (username && (await isUsernameTaken(username, user.id))) {
        setProfileErrors({ username: "That username is already taken." });
        document.getElementById("profile-username")?.focus();
        return;
      }
      const nextProfile = await updateProfile(user.id, {
        display_name: form.display_name.trim(),
        username: username || null,
        venmo_handle: form.venmo_handle.trim(),
        zelle_handle: normalizeZelleContact(form.zelle_handle),
        bio: form.bio.trim(),
      });
      setProfile(nextProfile);
      setEditing(false);
      toast("Profile saved", "success");
    } catch (error) {
      setProfileErrors({ save: error instanceof Error ? error.message : "Could not save your profile." });
    } finally {
      setSaving(false);
    }
  }

  async function exportData() {
    setExporting(true);
    try {
      const data = await exportMyAccountData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `mainpot-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast("Your data export is downloading.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't export your data.", "error");
    } finally {
      setExporting(false);
    }
  }

  async function requestDeletion() {
    setDeleting(true);
    try {
      await requestAccountDeletion();
      setDeletionRequest(await getAccountDeletionRequest());
      toast("Deletion requested. Support will process your account and confirm by email.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't request deletion.", "error");
    } finally {
      setDeleting(false);
    }
  }

  function resetForm() {
    setProfileErrors({});
    setForm({
      display_name: profile?.display_name ?? "",
      username: profile?.username ?? "",
      venmo_handle: profile?.venmo_handle ?? "",
      zelle_handle: profile?.zelle_handle ?? "",
      bio: profile?.bio ?? "",
    });
  }

  function startEditing() {
    resetForm();
    setEditing(true);
  }

  function cancelEditing() {
    resetForm();
    setEditing(false);
  }

  async function respondToInvite(
    invite: IncomingGameInviteMetadata,
    status: "accepted" | "declined",
  ) {
    setInviteBusyId(invite.id);
    try {
      const code = await respondToGameInvite(invite.id, status);
      if (status === "accepted") {
        if (!code) throw new Error("The invitation was accepted, but the room could not be opened. Refresh and try again.");
        router.push(`/game/${code}`);
      } else {
        setGameInvites((items) => items.filter((item) => item.id !== invite.id));
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not update the invitation.", "error");
    } finally {
      setInviteBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-(--ante-canvas)">
        <SiteNav />
        <main tabIndex={-1} id="main-content"><LoadingDashboard /></main>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-(--ante-canvas)">
        <SiteNav />
        <main tabIndex={-1} id="main-content" className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
          <Card className="text-center">
            <h1 className="text-xl font-semibold text-gray-950">Your dashboard could not load</h1>
            <p role="alert" className="mt-2 text-sm leading-6 text-gray-600">{loadError}</p>
            <Button className="mt-5" onClick={() => void load()}>Retry</Button>
          </Card>
        </main>
      </div>
    );
  }

  if (!user) return null;

  const showStats = !sectionErrors.Statistics && stats.gamesPlayed >= 2;
  const tableStats = [
    { label: stats.gamesPlayed >= 5 ? "Total result" : "Net result", value: formatSignedNet(stats.totalPL), tone: resultClass(stats.totalPL) },
    { label: "Games played", value: String(stats.gamesPlayed), tone: "text-gray-950" },
    ...(stats.gamesPlayed >= 5 ? [
      { label: "Win rate", value: `${stats.winRate}%`, tone: "text-gray-950" },
      { label: "Average game", value: formatSignedNet(stats.avgPL), tone: resultClass(stats.avgPL) },
    ] : []),
  ];
  const showHistory = games.length > 0 || Boolean(sectionErrors["Recent games"]) || stats.gamesPlayed > 0 || !unfinishedGames.length;
  const showFriendsCard = friendStats.length > 0 || Boolean(sectionErrors.Friends);
  const tableActions = (
    <div className="flex shrink-0 flex-wrap gap-2">
      <Link href="/create" className={`inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition-colors ${unfinishedGames.length ? "text-gray-800 underline underline-offset-4 hover:text-gray-950" : "app-primary-action"}`}>
        New game
      </Link>
      <Button ref={editButton} variant="ghost" className="h-auto! min-h-11 py-2" disabled={refreshing || Boolean(sectionErrors.Profile)} onClick={startEditing}>
        Edit profile
      </Button>
    </div>
  );

  return (
    <div className="min-h-screen bg-(--ante-canvas)">
      <SiteNav />
      <main tabIndex={-1} id="main-content" className="@container mx-auto w-full max-w-[608px] px-[16px] py-8 wrap-anywhere sm:max-w-[624px] sm:px-[24px] sm:py-12 [&_button]:min-h-11">
        {!editing && <section className="flex flex-col gap-5">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <div className="hidden @min-[18rem]:block">
              <Avatar profile={profile} email={user.email} size="lg" />
            </div>
            <div className="@container min-w-0 flex-1">
              <h1 className="text-xl font-semibold tracking-tight text-gray-950 @min-[14rem]:text-2xl @min-[19rem]:text-3xl">
                {profile?.display_name || user.email?.split("@")[0] || "Player"}
              </h1>
              <p className="mt-0.5 text-xs text-gray-600 @min-[14rem]:text-sm">
                {profile?.username ? `@${profile.username}` : "Add a username so friends can find you"}
              </p>
            </div>
          </div>
          {!unfinishedGames.length ? tableActions : null}
        </section>}

        {Object.keys(sectionErrors).length ? (
          <Card className="mt-6 border-amber-200" padding="sm">
            <p role="status" className="text-sm font-medium text-gray-950">Some dashboard sections are unavailable</p>
            <ul className="mt-2 space-y-1 text-sm text-gray-600">
              {Object.entries(sectionErrors).map(([section, message]) => <li key={section}>{message}</li>)}
            </ul>
            <Button variant="secondary" size="sm" className="mt-3" loading={refreshing} disabled={editing || saving} onClick={() => void load()}>Retry dashboard</Button>
          </Card>
        ) : null}
        {!editing && unfinishedGames.length ? (
          <section aria-label="Your unfinished games" className="mt-7">
            <div className={`${resumeStyles.savedGames} [--ink:var(--ante-ink)] [--rule:var(--ante-border)] [--sheet:var(--ante-surface)]`}>
              {unfinishedGames.map((game, index) => (
                <button
                  key={game.id}
                  type="button"
                  className={`${index === 0 ? resumeStyles.resumePrimary : resumeStyles.resumeOther} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)`}
                  onClick={() => navigateToFreshAppPage(`/game/${game.code}`)}
                >
                  <span>{game.status === "settling" ? "Finish cash-outs" : "Return to table"}</span>
                  <strong>{game.name}</strong>
                </button>
              ))}
            </div>
            <div className="mt-3">{tableActions}</div>
          </section>
        ) : null}

        {editing ? (
          <Card padding="none" className="p-[16px] @min-[36rem]:p-6">
            <h1 className="mb-5 text-xl font-semibold text-gray-950">Edit profile</h1>
            <form onSubmit={saveProfile} className="grid grid-cols-1 gap-5 @min-[36rem]:grid-cols-2">
              <Input id="profile-display-name" error={profileErrors.displayName} label="Display name" value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} maxLength={PLAYER_NAME_MAX_LENGTH} />
              <Input id="profile-username" error={profileErrors.username} label="Username" prefix="@" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value.replace(/^@/, "") })} placeholder="pocketaces" maxLength={USERNAME_MAX_LENGTH} autoCapitalize="none" spellCheck={false} />
              <Input label="Venmo username" prefix="@" value={form.venmo_handle} onChange={(event) => setForm({ ...form, venmo_handle: event.target.value.replace(/^@/, "") })} />
              <Input id="profile-zelle" error={profileErrors.zelle} label="Zelle email or U.S. mobile number" value={form.zelle_handle} onChange={(event) => setForm({ ...form, zelle_handle: event.target.value })} hint="For a mobile number, use a format like (312) 555-1234." />
              <p className="col-span-full -mt-2 text-xs leading-5 text-gray-500">
                Venmo and Zelle are optional. You review and send each payment yourself.
              </p>
              <label className="col-span-full">
                <span className="mb-1 block text-sm font-medium text-gray-700">Bio</span>
                <textarea value={form.bio} onChange={(event) => setForm({ ...form, bio: event.target.value })} maxLength={160} rows={3} className="w-full rounded-lg border border-(--ante-field-border) bg-white px-3 py-2 text-gray-900 placeholder:text-(--ante-field-hint) focus:border-gray-950 focus:outline-none focus:ring-2 focus:ring-gray-950/10" placeholder="Tuesday $20 home game" />
                <span className="mt-1 block text-xs leading-5 text-gray-500">Visible to friends and members who find you. Hidden in games and payment instructions.</span>
              </label>
              {profileErrors.save ? <p role="alert" className="col-span-full text-sm text-red-700">{profileErrors.save}</p> : null}
              <div className="col-span-full flex flex-wrap gap-2">
                <Button type="submit" loading={saving}>Save profile</Button>
                <Button type="button" variant="secondary" disabled={saving} onClick={cancelEditing}>Cancel</Button>
              </div>
            </form>
          </Card>
        ) : <>
        {gameInvites.length ? (
          <section aria-label="Game invitations" className="mt-7 space-y-2">
            {gameInvites.map((invite) => (
              <Card key={invite.id} padding="none" className="flex flex-col gap-3 border-gray-300 p-[16px] @min-[36rem]:flex-row @min-[36rem]:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Table invite</p>
                  <p className="mt-1 font-semibold text-gray-950">{invite.game.name}</p>
                  <p className="text-sm text-gray-500">{friendLabel(invite.inviter ?? { display_name: null, username: null })} invited you · {formatCurrency(invite.game.buy_in_amount)} buy-in</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<X size={16} />}
                    loading={inviteBusyId === invite.id}
                    disabled={inviteBusyId === invite.id}
                    onClick={() => void respondToInvite(invite, "declined")}
                  >
                    Decline
                  </Button>
                  <Button
                    size="sm"
                    leftIcon={<ArrowRight size={16} />}
                    loading={inviteBusyId === invite.id}
                    disabled={inviteBusyId === invite.id}
                    onClick={() => void respondToInvite(invite, "accepted")}
                  >
                    Join table
                  </Button>
                </div>
              </Card>
            ))}
          </section>
        ) : null}

        <div className="mt-8 space-y-8">
          {showHistory ? <section aria-labelledby="history-title">
            <h2 id="history-title" className="app-display-title mb-4 text-xl @min-[18rem]:text-2xl">Game history</h2>
            <div className="border-y border-(--ante-border) bg-(--ante-surface)">
              {sectionErrors["Recent games"] ? <p className="px-5 py-8 text-sm text-gray-600">Game history is unavailable. Use Retry dashboard to load your results.</p> : games.length ? (
                <ul className="divide-y divide-(--ante-border)">
                  {games.map((game) => (
                    <li key={game.gameId} className="px-4 py-3 wrap-anywhere sm:px-5">
                      <div className="grid items-baseline gap-x-3 @min-[18rem]:grid-cols-[minmax(0,1fr)_auto]">
                        <Link
                          href={`/game/${game.gameCode}`}
                          className="flex min-h-11 min-w-0 items-center py-2 wrap-anywhere font-semibold text-gray-950 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)"
                        >
                          <span className="min-w-0">{game.gameName}</span>
                        </Link>
                        <p className={`font-semibold tabular-nums @min-[18rem]:text-right ${resultClass(game.netResult)}`}>
                          {formatSignedNet(game.netResult)}
                        </p>
                      </div>
                      <p className="text-xs tabular-nums text-gray-600 @min-[24rem]:text-sm">
                        <time dateTime={game.date.toISOString()}>{game.date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</time>
                        <span aria-hidden="true"> · </span>
                        {game.playerCount} {game.playerCount === 1 ? "seat" : "seats"}
                        <span aria-hidden="true"> · </span>
                        {formatCurrency(game.buyInAmount)} buy-in
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3">
                        {showsPayments(game) && game.paymentProgress !== "none" ? <div role="group" aria-label={`Payment status for ${game.gameName}`} tabIndex={-1} className="flex min-w-0 flex-wrap items-center gap-x-2 rounded-sm text-sm text-gray-700 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent)">
                          <div aria-live="polite">
                            {game.paymentProgress ? (
                              <Link href={`/game/${game.gameCode}#payment-ledger`} aria-label={`${paymentLabel(game.paymentProgress)} · ${game.gameName}`} className={historyAction}>
                                {paymentLabel(game.paymentProgress)}
                              </Link>
                            ) : (
                              <span className="py-1">{paymentLabel(game.paymentProgress)}</span>
                            )}
                          </div>
                          {game.paymentProgress === null ? (
                            <button
                              type="button"
                              className={`${historyAction} cursor-pointer justify-center text-gray-600 hover:text-gray-950`}
                              aria-label={`Retry payment check for ${game.gameName}`}
                              onClick={(event) => {
                                event.currentTarget.parentElement?.focus();
                                setGames((current) => current.map((row) =>
                                  row.gameId === game.gameId ? { ...row, paymentProgress: undefined } : row
                                ));
                              }}
                            >Retry</button>
                          ) : null}
                        </div> : null}
                        <Link
                          href={`/create?name=${encodeURIComponent(game.gameName)}&buyin=${game.buyInAmount}`}
                          aria-label={`Play ${game.gameName} again`}
                          className={`${historyAction} ml-auto justify-end text-gray-600 hover:text-gray-950`}
                        >
                          Play again
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-4 py-6 sm:px-5">
                  <p className="font-medium text-gray-950">No final results yet</p>
                  <p className="mt-1 text-sm text-gray-600">Finished tables will appear here with your result and payment status.</p>
                  <AcePeek spot="lie" pose="sleep" className="mx-auto mt-3" />
                </div>
              )}
              {showStats ? (
                <dl aria-label="Poker statistics" className="flex flex-wrap gap-x-6 gap-y-2 border-t border-(--ante-border) px-4 py-4 text-sm sm:px-5">
                  {tableStats.map((item) => (
                    <div key={item.label} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <dt className="text-gray-600">{item.label}</dt>
                      <dd className={`font-semibold tabular-nums ${item.tone}`}>{item.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          </section> : null}

          {showFriendsCard ? <section className="@container border-y border-(--ante-border)">
            <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-gray-100 px-[16px] py-3 @min-[24rem]:px-5">
              <div>
                <h2 className="font-semibold text-gray-950">Friends</h2>
                {friendStats.length > 1 && <p className="text-xs text-gray-600">Ranked by total game result</p>}
              </div>
              <Link href="/friends" className="inline-flex min-h-[44px] items-center text-sm font-medium text-gray-900 underline underline-offset-4">{friendStats.length || sectionErrors.Friends ? "Manage friends" : "Find friends"}</Link>
            </div>
            {sectionErrors.Friends ? <p className="px-5 py-8 text-sm text-gray-600">Friend records are unavailable. Use Retry dashboard to load them.</p> : friendStats.length ? (
              <ol className="divide-y divide-gray-100">
                {friendStats.slice(0, 5).map((friend, index) => (
                  <li key={friend.userId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-[16px] py-3.5 @min-[24rem]:px-5">
                    {friendStats.length > 1 && <span className="hidden text-xs font-medium text-gray-600 @min-[21rem]:block">{index + 1}</span>}
                    <div className="hidden @min-[18rem]:block">
                      <Avatar profile={{ display_name: friend.displayName, username: friend.username, avatar_url: friend.avatarUrl }} size="sm" />
                    </div>
                    <div className="min-w-0 flex-auto basis-28">
                      <p className="text-sm font-medium text-gray-900">{friend.displayName || friend.username || "Player"}</p>
                      <p className="text-xs text-gray-500">{friend.gamesPlayed} {friend.gamesPlayed === 1 ? "game" : "games"}</p>
                    </div>
                    <span className={`text-sm font-semibold tabular-nums ${resultClass(friend.totalPL)}`}>{formatSignedNet(friend.totalPL)}</span>
                  </li>
                ))}
              </ol>
            ) : null}
          </section> : null}
        </div>

        <details className="mt-8 border-t border-(--ante-border) pb-0 open:pb-4">
          <summary className="app-touch-row cursor-pointer py-2 text-sm font-medium text-gray-800">Account data and deletion</summary>
          <p className="mt-3 text-sm leading-6 text-gray-600">Export your profile, templates, hosted game details, final results, friendships, invitations, and feedback.</p>
          <p className="mt-2 text-sm leading-6 text-gray-600">The export does not include detailed buy-in, cash-out, or payment ledgers. Support handles account deletion requests; deletion is not immediate.</p>
          <div className="mt-4 flex flex-wrap gap-3 [&_button]:h-auto [&_button]:min-h-11 [&_button]:py-2">
            <Button variant="secondary" onClick={exportData} loading={exporting}>Export my data</Button>
            {deletionRequest?.status === "pending" ? <Button variant="secondary" loading={deleting} onClick={async () => {
              setDeleting(true);
              try { await cancelAccountDeletion(); setDeletionRequest(await getAccountDeletionRequest()); toast("Deletion request cancelled"); }
              catch (error) { toast(error instanceof Error ? error.message : "Could not cancel deletion.", "error"); }
              finally { setDeleting(false); }
            }}>Cancel deletion request</Button> : null}
            {!sectionErrors["Deletion status"] && (!deletionRequest || deletionRequest.status === "cancelled") ? (
              <ConfirmButton
                loading={deleting}
                onConfirm={() => void requestDeletion()}
                confirmationTitle="Request account deletion?"
                confirmationDescription="Support will process your request and confirm by email. This cannot be undone once completed."
                confirmLabel="Request deletion"
              >
                Request account deletion
              </ConfirmButton>
            ) : null}
          </div>
          {deletionRequest ? (
            <p className="mt-3 text-sm leading-6 text-gray-600">
              Your deletion request is <span className="font-semibold text-gray-900">{deletionRequest.status}</span> and was requested on {new Date(deletionRequest.requested_at).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}. {deletionRequest.status === "pending" || deletionRequest.status === "processing" ? "Support will follow up by email. " : ""}For questions, contact <a className="font-medium text-gray-900 underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </p>
          ) : null}
          <p className="mt-3 text-xs leading-5 text-gray-500">Export files can include personal details and game history. Keep them private.</p>
        </details>
        </>}
      </main>
      <SiteFooter page="profile" />
    </div>
  );
}
