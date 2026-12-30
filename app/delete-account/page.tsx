import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LegalSection } from "@/components/LegalPage";
import { SUPPORT_EMAIL } from "@/lib/product";

export const metadata: Metadata = {
  title: "Delete your account or data",
  description: "How to have your Mainpot account or information deleted.",
};

const link = "font-medium text-gray-950 underline underline-offset-4";
const list = "list-disc space-y-2 pl-5";

export default function DeleteAccountPage() {
  const email = <a className={link} href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>;

  return (
    <LegalPage
      eyebrow="Mainpot"
      title="Delete your account or data"
      intro="How to have your Mainpot account or information deleted. You do not need to sign in to read this or to email us."
      effective="December 30, 2026"
    >
      <LegalSection title="If you have an account">
        <ol className="list-decimal space-y-2 pl-5">
          <li>Sign in to Mainpot, in the app or on the website.</li>
          <li>Open your Dashboard.</li>
          <li>At the bottom, open “Account data and deletion”. You can export your data there first.</li>
          <li>Choose “Request account deletion”, then “Request deletion”.</li>
        </ol>
        <p>A person deletes your account within 30 days and emails you. Until then you can cancel the request in the same place.</p>
      </LegalSection>

      <LegalSection title="Without an account, or if you cannot sign in">
        <p>Email {email}. We do it within 30 days and reply when it is done.</p>
        <ul className={list}>
          <li>If you have an account, write from its email address.</li>
          <li>If you played as a guest, send the game code and the name you used.</li>
          <li>If you hosted that game, we can delete the whole game. If someone else hosted it, we replace your name.</li>
        </ul>
        <p>We may ask a question to check that the name or game is yours.</p>
      </LegalSection>

      <LegalSection title="What we delete with an account">
        <ul className={list}>
          <li>Your email address and sign-in details, including anything Google sent us.</li>
          <li>Your profile: username, display name, picture, bio, Venmo and Zelle.</li>
          <li>Saved games and player lists, friends, invitations and game alerts.</li>
          <li>Your personal game history and results.</li>
          <li>Your rating comments.</li>
        </ul>
      </LegalSection>

      <LegalSection title="What stays, and why">
        <ul className={list}>
          <li>Games you hosted or played in stay, because they are the other players’ record too. Your name is replaced with “Deleted” and a short code. Buy-ins, chip counts, cash-outs, payments and times stay. If you hosted a game and want it gone, ask us by email.</li>
          <li>Rating scores stay with the game, as a number only.</li>
          <li>A random ID for your browser stays on those game records. It does not contain your name or email.</li>
          <li>Text people typed, such as a game name, stays as written. If it names you, tell us.</li>
          <li>Usage counts with scrambled IDs are removed from the database after 90 days. A private reporting copy may be kept longer.</li>
          <li>Backups may hold deleted information for a while. We also keep the emails you send us.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Guest games">
        <p>A guest game is one hosted without an account. You do not need to ask: it is removed 2 days after it ends, or 7 days after it starts if it is never ended.</p>
        <p>To keep your games, sign in on the same browser or app: tap “Save my stats” when a game ends, or choose “Sign in”. Games you hosted are then kept. A game hosted by someone without an account is still removed.</p>
        <p>Your browser keeps your name and recent games. Clear this site’s data in your browser to remove them.</p>
      </LegalSection>

      <p>See also the <Link className={link} href="/privacy">privacy policy</Link>.</p>
    </LegalPage>
  );
}
