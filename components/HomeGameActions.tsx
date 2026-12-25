"use client";

import Link from "next/link";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { useResumableGames } from "@/lib/use-resumable-games";
import styles from "./public-paper.module.css";

export default function HomeGameActions() {
  const games = useResumableGames();
  return (
    <>
      {games.length > 0 && (
        <section aria-label="Resume a saved game" className={styles.savedGames}>
          {games.map((game, index) => (
            <button
              key={game.code}
              type="button"
              className={index === 0 ? styles.resumePrimary : styles.resumeOther}
              onClick={() => navigateToFreshAppPage(`/game/${game.code}`)}
            >
              <span>{game.status === "settling" ? "Finish cash-outs" : "Resume game"}</span>
              <strong>{game.name}</strong>
            </button>
          ))}
        </section>
      )}
      <div className={styles.actions}>
        <Link href="/create" className={games.length ? styles.secondary : styles.primary}>Host a game</Link>
        <Link href="/join" className={games.length ? styles.quietAction : styles.secondary}>Join a table</Link>
      </div>
    </>
  );
}
