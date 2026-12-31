"use client";

import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { keep, recall } from "@/lib/account-memory";
import { formatSignedMoney } from "@/lib/format";
import type { GameHistory } from "@/lib/types";

/** Games render this many at a time as the list is scrolled. */
const STEP = 10;

function Row({ game }: { game: GameHistory }) {
  return (
    <li>
      <Link href={`/game/${game.gameCode}`} className="flex min-h-[62px] lg:min-h-[68px] w-full items-center justify-between gap-3 border-t border-(--ante-border) py-2 wrap-anywhere focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ante-accent)">
        <span className="min-w-0">
          {/* One line in the box, so every row is as tall and the last shows by half. */}
          <strong className="block text-lg font-semibold [@media(min-height:30em)]:truncate">{game.gameName}</strong>
          <span className="block text-sm text-gray-600 lg:text-base">
            {game.date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(game.date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) })}, {game.playerCount} {game.playerCount === 1 ? "player" : "players"}
          </span>
        </span>
        <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">{formatSignedMoney(game.netResult)}</span>
      </Link>
    </li>
  );
}

/**
 * Finished games in a box that scrolls by itself. `height` caps the box; a short
 * screen, or large text, shows every row.
 */
export default function GameBox({ title, games, height, className = "" }: {
  title: string;
  games: GameHistory[];
  height: string;
  className?: string;
}) {
  // How far the list was read, for coming back from a game.
  const memory = `games:${title}`;
  const [shown, setShown] = useState(() => recall<{ shown: number }>(memory)?.shown ?? STEP);
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLLIElement>(null);
  const titleId = useId();
  useLayoutEffect(() => { list.current!.scrollTop = recall<{ top: number }>(memory)?.top ?? 0; }, [memory]);
  // Whether there is more below, which the fade at the foot says.
  const [more, setMore] = useState(false);
  useEffect(() => {
    const ul = list.current!;
    const measure = () => setMore(ul.scrollHeight - ul.scrollTop - ul.clientHeight > 1);
    // Also measures once at the start.
    const observer = new ResizeObserver(measure);
    observer.observe(ul);
    ul.addEventListener("scroll", measure, { passive: true });
    return () => { observer.disconnect(); ul.removeEventListener("scroll", measure); };
  }, [shown, games.length]);
  useEffect(() => {
    if (!end.current) return;
    const boxed = getComputedStyle(list.current!).overflowY === "auto";
    // Watching again after each step loads on while the end is still in sight.
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setShown((count) => count + STEP);
    }, { root: boxed ? list.current : null, rootMargin: "0px 0px 200px" });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [shown, games.length]);
  return (
    <section aria-labelledby={titleId} className={className}>
      <h2 id={titleId} className="border-b border-(--ante-border) pb-1 font-semibold">{title}</h2>
      {/* Tabbing onto the last row drawn draws the next ones before the key is pressed again. */}
      <ul ref={list} className={`scroll-pb-12 [&>li:first-child>a]:border-t-0 [@media(min-height:30em)]:overflow-y-auto ${height} ${more ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]" : ""}`}
        onClick={() => keep(memory, { shown, top: list.current!.scrollTop })}
        onFocus={(event) => { if (event.target.parentElement?.nextElementSibling === end.current) setShown((count) => count + STEP); }}>
        {games.slice(0, shown).map((game) => <Row key={game.gameId} game={game} />)}
        {shown < games.length ? <li ref={end} aria-hidden className="h-px" /> : null}
      </ul>
    </section>
  );
}
