import Link from "next/link";
import PlainScreen from "@/components/PlainScreen";
import styles from "@/components/public-paper.module.css";

export default function NotFound() {
  return (
    <PlainScreen title="Page not found" pose="around" actions={<>
      <Link href="/join" className={styles.primary}>Join a game</Link>
      <Link href="/" className={styles.secondary}>Back home</Link>
    </>}>
      <p>Check the link, or join a game with its six-character code.</p>
    </PlainScreen>
  );
}
