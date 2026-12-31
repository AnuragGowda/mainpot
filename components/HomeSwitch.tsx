"use client";

import { pastedSeatClaimPath } from "@/lib/seat-claim";
import Link from "next/link";
import Ace from "@/components/Ace";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import BrandHomeLink from "@/components/BrandHomeLink";
import GameBox from "@/components/GameBox";
import Button from "@/components/ui/Button";
import { forgetAccount, keep, keepFor, recall } from "@/lib/account-memory";
import { getCurrentUser } from "@/lib/auth-client";
import { getProfileById } from "@/lib/friends";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { normalizeRoomCode, ROOM_CODE_LENGTH } from "@/lib/roomcode";
import { getUserGames } from "@/lib/stats";
import type { GameHistory } from "@/lib/types";
import { MAY_STILL_BE_OPEN_MS, useResumableGames, type ResumableGame } from "@/lib/use-resumable-games";

function recentCodes(games: GameHistory[]) {
  return games.filter((game) => Date.now() - game.date.getTime() < MAY_STILL_BE_OPEN_MS).map((game) => game.gameCode);
}

interface Remembered {
  games: GameHistory[];
  /** The account's first name, or null without one. */
  name: string | null;
}

/** `account` starts from the server's answer, so nobody signed in is shown the landing page. */
function useAccount(account: boolean) {
  const [state, setState] = useState(() => {
    const held = recall<Remembered>("home");
    const games = held?.games ?? [];
    return { signedIn: account, loading: account && !held, name: held ? held.name : account ? undefined : null, games, recent: recentCodes(games) };
  });
  useEffect(() => {
    if (!account) return;
    let active = true;
    void getCurrentUser()
      .then(async (user) => {
        // The session has gone since the server saw it.
        if (!user || user.is_anonymous) {
          forgetAccount();
          if (active) setState({ signedIn: false, loading: false, name: null, games: [], recent: [] });
          return;
        }
        keepFor(user.id);
        // Either may fail by itself. The You page reports it; home keeps what it had.
        const held = recall<Remembered>("home");
        const [games, name] = await Promise.all([
          getUserGames(user.id, 20).catch(() => held?.games ?? []),
          getProfileById(user.id).then((profile) => profile?.display_name?.trim().split(/\s+/)[0] || null, () => held?.name ?? null),
        ]);
        keep("home", { games, name });
        if (active) setState({ signedIn: true, loading: false, name, games, recent: recentCodes(games) });
      })
      .catch(() => { if (active) setState((before) => ({ ...before, loading: false, name: before.name ?? null })); });
    return () => { active = false; };
  }, [account]);
  return state;
}

function openDetail({ status, left }: ResumableGame) {
  return status === "ended" ? `Still open, ${left} ${left === 1 ? "payment" : "payments"} left` : "Still open";
}

function JoinByCode() {
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);
  // A pasted private seat link keeps its claim, not only its room code.
  const [claim, setClaim] = useState<string | null>(null);

  function join(event: FormEvent) {
    event.preventDefault();
    if (code.length !== ROOM_CODE_LENGTH) return setError(true);
    navigateToFreshAppPage((claim ?? `/game/${code}`) as `/${string}`);
  }

  return (
    <form onSubmit={join} noValidate>
      <label htmlFor="home-code" className="mb-2 block font-semibold">Join with a code</label>
      <div className="flex gap-2">
        <input id="home-code" value={code} autoComplete="off" autoCapitalize="characters" spellCheck={false}
          aria-invalid={error || undefined} aria-describedby={error ? "home-code-error" : undefined}
          onChange={(event) => {
            const path = pastedSeatClaimPath(event.target.value, window.location.origin);
            setClaim(path);
            setCode(normalizeRoomCode(path ?? event.target.value));
            setError(false);
          }}
          className="h-[52px] min-w-0 flex-1 rounded-[10px] border border-(--ante-field-border) bg-white px-3.5 text-base font-semibold tracking-widest uppercase" />
        <Button type="submit" variant="secondary" className="h-[52px]! min-w-[72px]">Join</Button>
      </div>
      {error ? <p id="home-code-error" role="alert" className="mt-1 text-sm text-red-700">Enter the six-character code.</p> : null}
    </form>
  );
}

/** Ace's welcome: him standing on the panel's floor, with soft circles turning behind him. */
function Hello({ name }: { name: string | null | undefined }) {
  return (
    <div className="home-hello relative flex h-[clamp(8.5rem,23dvh,12rem)] items-end gap-2 overflow-hidden rounded-2xl bg-(--ante-soft) pr-3 pl-4 max-[20em]:h-auto max-[20em]:py-5 lg:h-80 lg:pr-6 lg:pl-8">
      <div aria-hidden="true" className="home-circles"><i /><i /><i /></div>
      <h1 className="app-display-title relative min-w-0 flex-1 self-center text-[clamp(1.5rem,7.4vw,2rem)] wrap-anywhere lg:text-[2.5rem]">
        {name === undefined ? "\u00a0" : name ? <>Hi, <bdi>{name}</bdi></> : "Hi there"}
      </h1>
      <Ace entrance="pop" tappable className="ace-host relative aspect-[330/378] h-[calc(100%-2rem)] w-auto shrink-0 max-[20em]:hidden!" />
    </div>
  );
}

/** First visits see the landing page. Anyone signed in or with a game to return to gets their games. */
export default function HomeSwitch({ account, children }: { account: boolean; children: ReactNode }) {
  const { signedIn, loading, name, games: history, recent } = useAccount(account);
  const openGames = useResumableGames(recent);
  const open = new Set(openGames.map((game) => game.code));
  const finished = history.filter((game) => !open.has(game.gameCode));
  if (!signedIn && !openGames.length) return children;
  // A wide window has a second column only where there is, or may yet be, something for it.
  const beside = loading || openGames.length > 0 || finished.length > 0;
  const twins = (name: string) => openGames.filter((game) => game.name === name).length > 1;

  // With a game open, going back to the newest one is the thing to do.
  const newest = openGames.reduce<ResumableGame | undefined>((latest, game) => !latest || game.createdAt > latest.createdAt ? game : latest, undefined);

  const openList = openGames.length ? (
    <section aria-label="Open games" className="divide-y divide-(--ante-border) rounded-2xl bg-(--ante-soft) px-4 wrap-anywhere">
      {openGames.map((game) => (
        <button key={game.code} type="button" aria-label={`Open ${game.name}`} onClick={() => navigateToFreshAppPage(`/game/${game.code}`)}
          className="flex min-h-[62px] w-full items-center justify-between gap-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
          <span className="min-w-0 flex-1">
            <strong className="block text-lg leading-tight font-semibold">{game.name}</strong>
            <span className="block text-sm text-gray-600 lg:text-base">
              {openDetail(game)}
              {twins(game.name) ? `, started ${new Date(game.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
            </span>
          </span>
          <span className={`inline-flex min-h-11 shrink-0 items-center rounded-xl px-4 font-semibold ${game === newest ? "app-primary-action" : "bg-gray-200"}`}>Open</span>
        </button>
      ))}
    </section>
  ) : null;

  return (
    <div data-account-home className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-[20px] pb-[calc(2rem+env(safe-area-inset-bottom))] lg:max-w-[1120px]">
      <header className="flex min-h-[60px] flex-wrap items-center justify-between">
        <BrandHomeLink />
        <Link href={signedIn ? "/dashboard" : "/signin"} className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-[10px] px-2 -mr-2 font-semibold text-gray-600">
          {signedIn ? "You" : "Sign in"}
        </Link>
      </header>
      <div className={`mt-2 lg:mt-[7vh] ${beside ? "lg:grid lg:grid-cols-2 lg:items-start lg:gap-16" : "lg:mx-auto lg:w-[32rem]"}`}>
        <div>
          <Hello name={name} />
          <div className="mt-4 space-y-3">
            <Link href="/create" className={`flex min-h-[54px] items-center justify-center rounded-xl font-semibold ${newest ? "bg-(--ante-soft) hover:bg-gray-200" : "app-primary-action"}`}>Host a game</Link>
            <JoinByCode />
          </div>
          {/* On a phone it comes last, so nothing moves when it arrives. */}
          {openList ? <div className="mt-4 lg:hidden">{openList}</div> : null}
        </div>
        <div className="min-w-0">
          {openList ? <div className="hidden lg:mb-8 lg:block">{openList}</div> : null}
          {finished.length ? <GameBox title="Last games" games={finished} height="[@media(min-height:30em)]:max-h-[min(13.75rem,33dvh)] lg:[@media(min-height:30em)]:max-h-[25rem]" className="mt-5 lg:mt-0" /> : null}
        </div>
      </div>
    </div>
  );
}
