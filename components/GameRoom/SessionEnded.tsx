import Link from "next/link";
import PlainScreen from "@/components/PlainScreen";
import styles from "@/components/public-paper.module.css";

/** Shown in place of the table once this browser's session is gone. A game that is over takes no new seat. */
export default function SessionEnded({ code, guest, over, onRejoin }: { code: string; guest: boolean; over: boolean; onRejoin: () => void }) {
  return (
    <PlainScreen title={guest ? "You were signed out of your seat" : "Sign in again to get your seat back"} pose="worry" actions={guest ? (
      over ? <Link href="/" className={styles.primary}>Back home</Link>
        : <button type="button" className={styles.primary} onClick={onRejoin}>Join again</button>
    ) : (
      <Link href={`/signin?next=${encodeURIComponent(`/game/${code}`)}`} className={styles.primary}>Sign in</Link>
    )}>
      <p>
        {!guest ? "Your seat and its amounts are still on the table."
          : over ? "Ask the host to check your buy-ins."
            : "Join again and tell the host, so they can fix your old buy-ins."}
      </p>
    </PlainScreen>
  );
}
