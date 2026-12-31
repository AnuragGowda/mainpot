import Link from "next/link";
import PlainScreen from "@/components/PlainScreen";
import styles from "@/components/public-paper.module.css";

/** Shown in place of the table once this browser's session is gone. */
export default function SessionEnded({ code, guest, onRejoin }: { code: string; guest: boolean; onRejoin: () => void }) {
  return (
    <PlainScreen title={guest ? "Your guest session ended" : "Sign in again to get your seat back"} actions={guest ? (
      <button type="button" className={styles.primary} onClick={onRejoin}>Join again</button>
    ) : (
      <Link href={`/signin?next=${encodeURIComponent(`/game/${code}`)}`} className={styles.primary}>Sign in</Link>
    )}>
      <p>
        {guest
          ? "This browser can’t get your old seat back. Join again under a new name and ask the host to check the old one."
          : "Your seat and its amounts are still on the table."}
      </p>
    </PlainScreen>
  );
}
