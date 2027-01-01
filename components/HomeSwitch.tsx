"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Ace from "@/components/Ace";
import BrandHomeLink from "@/components/BrandHomeLink";
import PwaInstallCard from "@/components/PwaInstallCard";
import CodeBoxes, { NO_CODE, readCodeEntry, type CodeEntry } from "@/components/CodeBoxes";
import { closeQuestion, useCloseGame, useClosedBar } from "@/components/OpenGameFirst";
import type { Undoable } from "@/components/GameRoom/use-undo";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { forgetAccount, keep, keepFor, recall } from "@/lib/account-memory";
import { getCurrentUser } from "@/lib/auth-client";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { formatMoney } from "@/lib/format";
import { getAccountName } from "@/lib/friends";
import { validatePlayerName } from "@/lib/name-validation";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { withTimeout } from "@/lib/request-timeout";
import { onPageRestored } from "@/lib/restore";
import { ROOM_CODE_LENGTH } from "@/lib/roomcode";
import { ACTIVE_GAMES_CHANGED, getLastBuyIn, getPlayerName } from "@/lib/session";
import { buyInRow, defaultGameName, findOpenGames, PRESETS, startFailure, startGame } from "@/lib/start-game";
import { getUserGames } from "@/lib/stats";
import { MAY_STILL_BE_OPEN_MS, useResumableGames, type ResumableGame } from "@/lib/use-resumable-games";

/** The longest the panel waits to hear whether a game is open. */
const OPEN_CHECK_MS = 1_500;

/**
 * `account` starts from the server's answer, so nobody signed in is shown the landing page.
 * `recent` holds the account's newest games, which may still be open for payments.
 */
function useAccount(account: boolean) {
  const [state, setState] = useState(() => ({ signedIn: account, recent: recall<string[]>("home") ?? [], loaded: !account }));
  useEffect(() => {
    if (!account) return;
    let active = true;
    void getCurrentUser()
      .then(async (user) => {
        // The session has gone since the server saw it.
        if (!user || user.is_anonymous) {
          forgetAccount();
          if (active) setState({ signedIn: false, recent: [], loaded: true });
          return;
        }
        keepFor(user.id);
        const recent = (await getUserGames(user.id, 20))
          .filter((game) => Date.now() - game.date.getTime() < MAY_STILL_BE_OPEN_MS)
          .map((game) => game.gameCode);
        keep("home", recent);
        if (active) setState({ signedIn: true, recent, loaded: true });
      })
      // What was remembered stays; the You page reports the failure.
      .catch(() => { if (active) setState((current) => ({ ...current, loaded: true })); });
    return () => { active = false; };
  }, [account]);
  return state;
}

function openDetail({ status, left }: ResumableGame) {
  return status === "ended" ? `Still open, ${left} ${left === 1 ? "payment" : "payments"} left` : "Still open";
}

const panel = "rounded-[20px] p-5";
const titleSize = "text-[2.75rem] leading-[1.05] font-bold [@media(max-width:359px)]:text-[2.25rem] [@media(min-height:750px)]:text-[3.25rem]";
/** The width "a game" takes at each of those sizes, with the air beside it. */
const titleRoom = "[--title:11.5rem] [@media(max-width:359px)]:[--title:10.25rem] [@media(min-height:750px)]:[--title:13.25rem]";
const solid = "h-[54px] w-full rounded-xl bg-white text-lg font-bold text-(--ante-brand) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60";

/** The plum panel: a title, Ace standing behind the lower part, and what there is to do. */
function Panel({ title, ace, waiting, children }: { title: ReactNode; ace: { room: string; box: string; width: string }; waiting?: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby="home-host" aria-busy={waiting || undefined}
      className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[20px] bg-(--ante-brand) text-white lg:col-start-1 lg:row-span-2 lg:row-start-1">
      <div className={`relative flex flex-1 flex-col px-5 pt-5 ${ace.room}`}>
        <div className={waiting ? "invisible" : ""}>{title}</div>
        <div className={`pointer-events-none ${ace.box}`}>
          <div className="absolute inset-0 [container-type:size]">
            <Ace pose="aside" className={`ace-host absolute right-1 bottom-0 aspect-[330/378] h-auto translate-y-[32%] ${ace.width}`} />
          </div>
        </div>
      </div>
      <div className={`relative bg-[#4b2159] p-4 [@media(max-height:600px)]:py-3 ${waiting ? "invisible" : ""}`}>{children}</div>
    </section>
  );
}

/** Start makes the game at once, under the account's name. */
function HostPanel({ signedIn, waiting }: { signedIn: boolean; waiting: boolean }) {
  const { toast } = useToast();
  const [buyIn, setBuyIn] = useState("20");
  const [buyIns, setBuyIns] = useState(PRESETS);
  const [other, setOther] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    const last = Number(getLastBuyIn());
    if (validateCurrencyAmount(last, { allowZero: false })) return;
    setBuyIn(String(last));
    setBuyIns(buyInRow(String(last)));
  }, []);
  useEffect(() => onPageRestored(() => {
    inFlight.current = false;
    setStarting(false);
  }), []);

  function choose(amount: string | null) {
    setOther(amount === null);
    setBuyIn(amount ?? "");
    setError(null);
  }

  async function start() {
    if (inFlight.current) return;
    const amount = Number(buyIn);
    const invalid = buyIn.trim() ? validateCurrencyAmount(buyIn, { allowZero: false }) : "Enter the buy-in.";
    if (invalid) return setError(invalid);
    inFlight.current = true;
    setStarting(true);
    try {
      const name = (signedIn
        ? await withTimeout(getAccountName(), "Could not read your name.", 4_000).catch(() => null)
        : getPlayerName())?.trim();
      if (!name || validatePlayerName(name)) return navigateToFreshAppPage(`/create?buyin=${amount}`);
      // Another tab or device may have hosted since. /create says what to do about it.
      if ((await findOpenGames()).length) return navigateToFreshAppPage(`/create?buyin=${amount}`);
      const code = await startGame(defaultGameName(), name, amount);
      navigateToFreshAppPage(`/game/${code}`);
    } catch (failure) {
      toast(startFailure(failure), "error");
      inFlight.current = false;
      setStarting(false);
    }
  }

  return (
    // Ace stands beside the title, or below it where the panel is tall enough for him to be bigger.
    <Panel waiting={waiting} ace={{ room: `min-h-36 ${titleRoom}`, box: "absolute inset-0", width: "w-[min(260px,max((100cqw_-_var(--title))*1.1,min(75cqw,(100cqh_-_10rem)*1.25)),100cqh*1.15)]" }}
      title={<h2 id="home-host" className={titleSize}>Host <br />a game</h2>}>
      <fieldset disabled={starting} className="min-w-0">
        <legend className="mb-1.5 text-sm font-semibold">Buy-in</legend>
        <div className="grid grid-cols-4 gap-2">
          {[...buyIns, null].map((amount) => {
            const pressed = amount === null ? other : !other && buyIn === amount;
            return (
              <button key={amount ?? "other"} type="button" aria-pressed={pressed} onClick={() => choose(amount)}
                className={`min-h-12 min-w-0 rounded-[10px] font-semibold focus-visible:outline-2 focus-visible:outline-white ${pressed ? "bg-[#d9b8e8] text-(--ante-brand)" : "bg-white/15"}`}>
                {amount ? formatMoney(Number(amount)) : "Other"}
              </button>
            );
          })}
        </div>
        {other ? (
          <div className="mt-2">
            <Input aria-label="Buy-in amount" aria-invalid={error ? true : undefined} type="text" inputMode="decimal" prefix="$" autoFocus
              className="h-12!" value={buyIn} onChange={(event) => { setBuyIn(event.target.value); setError(null); }}
              onKeyDown={(event) => { if (event.key === "Enter") void start(); }} />
          </div>
        ) : null}
      </fieldset>
      {error ? <p role="alert" className="mt-1.5 text-sm">{error}</p> : null}
      <button type="button" disabled={starting} onClick={() => void start()} className={`mt-3 ${solid}`}>{starting ? "Starting…" : "Start"}</button>
    </Panel>
  );
}

/** The game this person hosts, with its way back in and, where one is safe, its way out. */
function OpenPanel({ game, onClosed }: { game: ResumableGame; onClosed: (undoable?: Undoable) => void }) {
  const { finished, even, asking, setAsking, busy, closeEven, markAllPaidAndClose } =
    useCloseGame(game, (undoable) => {
      onClosed(undoable);
      window.dispatchEvent(new Event(ACTIVE_GAMES_CHANGED));
    });
  const quiet = "mt-1 min-h-11 w-full rounded-lg font-semibold focus-visible:outline-2 focus-visible:outline-white disabled:opacity-60";

  return (
    <>
      {/* Under the title, however long the name. */}
      <Panel ace={{ room: "min-h-36 [@media(max-width:359px)]:min-h-60", box: "relative min-h-0 flex-1", width: "w-[min(240px,70cqw,92cqh)]" }}
        title={(
          <>
            <h2 id="home-host" className={`line-clamp-2 wrap-anywhere ${game.name.length > 14 ? "text-[2rem] leading-tight font-bold" : titleSize}`}>{game.name}</h2>
            <p className="mt-1">{openDetail(game)}</p>
          </>
        )}>
        <button type="button" onClick={() => navigateToFreshAppPage(`/game/${game.code}`)} className={solid}>Open</button>
        {finished ? (
          <button type="button" disabled={busy} onClick={() => void markAllPaidAndClose()} className={quiet}>Mark all paid and close</button>
        ) : even ? (
          <button type="button" onClick={() => setAsking(true)} className={quiet}>Close it, nobody won or lost</button>
        ) : null}
      </Panel>
      {asking ? (
        <Sheet title={`Close ${game.name}?`} busy={busy} onClose={() => setAsking(false)}>
          <p className="mt-1 mb-4 text-gray-600">{closeQuestion}</p>
          <Button fullWidth className="h-[54px]!" loading={busy} onClick={() => void closeEven()}>Close it</Button>
          <Button variant="ghost" fullWidth className="mt-1" disabled={busy} onClick={() => setAsking(false)}>Keep it open</Button>
        </Sheet>
      ) : null}
    </>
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

/** A person on a card, for the way to You. */
function YouDrawing() {
  return (
    <svg aria-hidden="true" viewBox="0 0 44 44" className="size-11">
      <path d="M9.5 6.2Q9.7 3.6 12.3 3.2L31.5 1.6Q34.4 1.5 34.8 4.3L38.3 35.6Q38.5 38.6 35.6 38.9L13 40.6Q10 40.7 9.8 37.8Z" transform="translate(-2 1)" fill="#d9b8e8" />
      <g transform="translate(22 22.3) rotate(-4) scale(1.17) translate(-22 -24.6)" fill="#5a2a6b">
        <circle cx="22" cy="16.4" r="4.9" />
        <path d="M22 21.7C23.6 25 31 26.6 31 32.4Q31 33.8 29.6 33.8L14.4 33.8Q13 33.8 13 32.4C13 26.6 20.4 25 22 21.7Z" />
      </g>
    </svg>
  );
}

/** First visits see the landing page. Anyone signed in or with a game to return to gets Host and Join. */
export default function HomeSwitch({ account, children }: { account: boolean; children: ReactNode }) {
  const { signedIn, recent, loaded } = useAccount(account);
  const { games: openGames, read } = useResumableGames(recent);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), OPEN_CHECK_MS);
    return () => window.clearTimeout(timer);
  }, []);
  // A remembered game is simply there; one found later opens its room.
  const [late] = useState(() => !openGames.length);
  // Closing a game here leaves Home in place, also for someone signed out.
  const [closed, setClosed] = useState(false);
  const undoBar = useClosedBar(() => window.dispatchEvent(new Event(ACTIVE_GAMES_CHANGED)));
  if (!signedIn && !openGames.length && !closed) return children;
  const twins = (name: string) => openGames.filter((game) => game.name === name).length > 1;

  const newestFirst = [...openGames].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const hosted = newestFirst.find((game) => game.hosted);
  const others = newestFirst.filter((game) => game !== hosted);
  // With nothing of their own open, going back to the newest game they joined is the thing to do.
  const newest = hosted ? undefined : others[0];

  const openList = others.length ? (
    <section aria-label="Open games" className={`divide-y divide-(--ante-border) rounded-2xl bg-(--ante-soft) px-4 wrap-anywhere ${others.length > 2 ? "[@media(min-height:30em)]:max-h-[9.25rem] [@media(min-height:30em)]:overflow-y-auto" : ""}`}>
      {others.map((game) => (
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
    <div data-account-home className={`mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-[20px] lg:max-w-[1120px] ${undoBar.closed ? "pb-[calc(5.5rem+env(safe-area-inset-bottom))]" : "pb-[calc(1.25rem+env(safe-area-inset-bottom))]"}`}>
      <header className="flex min-h-[60px] flex-wrap items-center justify-between">
        <BrandHomeLink />
        {signedIn ? (
          <Link href="/dashboard" aria-label="You" className="-mr-1.5 size-11 shrink-0 rounded-xl focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
            <YouDrawing />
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
          {hosted
            ? <OpenPanel key={hosted.code + hosted.status} game={hosted} onClosed={(undoable) => { setClosed(true); undoBar.offer(undoable); }} />
            : <HostPanel signedIn={signedIn} waiting={!waited && !(loaded && read)} />}
          <JoinPanel />
        </div>
      </div>
      {signedIn ? <PwaInstallCard ready={loaded && read && !openGames.length} /> : null}
      {undoBar.bar}
    </div>
  );
}
