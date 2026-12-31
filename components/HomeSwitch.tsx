"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { User } from "lucide-react";
import Ace from "@/components/Ace";
import BrandHomeLink from "@/components/BrandHomeLink";
import CodeBoxes, { NO_CODE, readCodeEntry, type CodeEntry } from "@/components/CodeBoxes";
import { forgetAccount, keep, keepFor, recall } from "@/lib/account-memory";
import { getCurrentUser } from "@/lib/auth-client";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { ROOM_CODE_LENGTH } from "@/lib/roomcode";
import { getUserGames } from "@/lib/stats";
import { MAY_STILL_BE_OPEN_MS, useResumableGames, type ResumableGame } from "@/lib/use-resumable-games";

/**
 * `account` starts from the server's answer, so nobody signed in is shown the landing page.
 * `recent` holds the account's newest games, which may still be open for payments.
 */
function useAccount(account: boolean) {
  const [state, setState] = useState(() => ({ signedIn: account, recent: recall<string[]>("home") ?? [] }));
  useEffect(() => {
    if (!account) return;
    let active = true;
    void getCurrentUser()
      .then(async (user) => {
        // The session has gone since the server saw it.
        if (!user || user.is_anonymous) {
          forgetAccount();
          if (active) setState({ signedIn: false, recent: [] });
          return;
        }
        keepFor(user.id);
        const recent = (await getUserGames(user.id, 20))
          .filter((game) => Date.now() - game.date.getTime() < MAY_STILL_BE_OPEN_MS)
          .map((game) => game.gameCode);
        keep("home", recent);
        if (active) setState({ signedIn: true, recent });
      })
      // What was remembered stays; the You page reports the failure.
      .catch(() => undefined);
    return () => { active = false; };
  }, [account]);
  return state;
}

function openDetail({ status, left }: ResumableGame) {
  return status === "ended" ? `Still open, ${left} ${left === 1 ? "payment" : "payments"} left` : "Still open";
}

const panel = "rounded-[20px] p-5";

/** The whole panel is the one link. Ace is behind its bottom edge, which cuts him above the legs. */
function HostPanel({ quiet }: { quiet: boolean }) {
  return (
    <Link href="/create" aria-labelledby="home-host" aria-describedby="home-host-line"
      className={`${panel} flex min-w-0 flex-1 flex-col overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ante-accent) lg:col-start-1 lg:row-span-2 lg:row-start-1 ${quiet ? "bg-(--ante-soft)" : "app-primary-action"}`}>
      <h2 id="home-host" className="text-[1.875rem] leading-tight font-bold">Host a game</h2>
      <p id="home-host-line">Friends scan a code to join.</p>
      <span className="mt-3 flex min-h-24 flex-1 items-end gap-3">
        <span aria-hidden="true" className="inline-flex h-[50px] shrink-0 items-center rounded-xl bg-white px-6 font-semibold whitespace-nowrap text-gray-950">Start</span>
        {/* Ace takes what the button leaves, up to his size for this height of phone. */}
        <span className="relative -mr-5 min-w-0 flex-1 self-stretch [container-type:size]">
          <Ace className={`ace-host absolute right-0 -bottom-5 aspect-[330/378] h-auto translate-y-[32%] ${quiet ? "w-[min(26.4dvh,205px,100cqw,(100cqh+1.25rem)*1.27)]" : "w-[min(30dvh,230px,100cqw,(100cqh+1.25rem)*1.27)]"}`} />
        </span>
      </span>
    </Link>
  );
}

function JoinPanel() {
  const [entry, setEntry] = useState(NO_CODE);
  const [short, setShort] = useState(false);
  const open = ({ code, claim }: CodeEntry) => navigateToFreshAppPage((claim ?? `/game/${code}`) as `/${string}`);

  return (
    <section aria-labelledby="home-join" className={`${panel} mt-3 bg-(--ante-soft) lg:col-start-2 lg:mt-0 lg:self-start`}>
      <h2 id="home-join" className="mb-3 text-lg leading-tight font-semibold">Join with a code</h2>
      <CodeBoxes id="home-code" entry={entry} error={short ? "Enter the six-character code." : null} enterKeyHint="go"
        onText={(raw) => {
          const next = readCodeEntry(raw);
          setEntry(next);
          setShort(false);
          if (next.code.length === ROOM_CODE_LENGTH) open(next);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          if (entry.code.length === ROOM_CODE_LENGTH) open(entry);
          else setShort(true);
        }} />
    </section>
  );
}

/** First visits see the landing page. Anyone signed in or with a game to return to gets Host and Join. */
export default function HomeSwitch({ account, children }: { account: boolean; children: ReactNode }) {
  const { signedIn, recent } = useAccount(account);
  const openGames = useResumableGames(recent);
  // A remembered game is simply there; one found later opens its room.
  const [late] = useState(() => !openGames.length);
  if (!signedIn && !openGames.length) return children;
  const twins = (name: string) => openGames.filter((game) => game.name === name).length > 1;

  // With a game open, going back to the newest one is the thing to do.
  const newest = openGames.reduce<ResumableGame | undefined>((latest, game) => !latest || game.createdAt > latest.createdAt ? game : latest, undefined);

  const openList = openGames.length ? (
    <section aria-label="Open games" className={`divide-y divide-(--ante-border) rounded-2xl bg-(--ante-soft) px-4 wrap-anywhere ${openGames.length > 2 ? "[@media(min-height:30em)]:max-h-[9.25rem] [@media(min-height:30em)]:overflow-y-auto" : ""}`}>
      {openGames.map((game) => (
        <button key={game.code} type="button" aria-label={`Open ${game.name}`} onClick={() => navigateToFreshAppPage(`/game/${game.code}`)}
          className="flex min-h-[62px] w-full items-center justify-between gap-3 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ante-accent)">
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
    <div data-account-home className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-[20px] pb-[calc(1.25rem+env(safe-area-inset-bottom))] lg:max-w-[1120px]">
      <header className="flex min-h-[60px] flex-wrap items-center justify-between">
        <BrandHomeLink />
        {signedIn ? (
          <Link href="/dashboard" aria-label="You" className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-(--ante-soft) focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
            <User aria-hidden className="size-5" />
          </Link>
        ) : (
          <Link href="/signin" className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-[10px] px-2 -mr-2 font-semibold text-gray-600">Sign in</Link>
        )}
      </header>
      <h1 className="sr-only">Home</h1>
      <div className="flex flex-1 flex-col pt-1 lg:mx-auto lg:w-full lg:max-w-[52rem] lg:justify-center">
        <div className="flex flex-1 flex-col lg:grid lg:h-[26.25rem] lg:flex-none lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-x-3">
          {openList ? (
            <div className={`lg:col-start-2 ${late ? "home-open-late" : ""}`}><div className="pb-3">{openList}</div></div>
          ) : null}
          <HostPanel quiet={openGames.length > 0} />
          <JoinPanel />
        </div>
      </div>
    </div>
  );
}
