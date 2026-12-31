import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LegalSection } from "@/components/LegalPage";
import { SUPPORT_EMAIL } from "@/lib/product";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What Mainpot stores, why, and how to have it deleted.",
};

const link = "font-medium text-gray-950 underline underline-offset-4";

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      intro="Mainpot keeps the record of a home poker game. It does not hold or send money. We do not sell your information or use it for targeted ads."
      effective="December 30, 2026"
    >
      <LegalSection title="What we store">
        <p>Games: the game name, player names, buy-ins, chip counts, cash-outs, who owes who, payments marked as sent, and a history of changes with times.</p>
        <p>Accounts: your email address. With Google sign-in, also the name and picture Google sends us. Mainpot has no passwords. We email you a code to sign in.</p>
        <p>What you choose to add: name, username, bio, saved games and player lists, friends and invitations.</p>
        <p>Mainpot no longer collects or shows Venmo or Zelle details. Any you saved earlier stay stored until your account is deleted.</p>
        <p>Ratings: after a game you can give a score from 1 to 5. You can also write a comment of up to 500 characters. Both are saved with the game.</p>
        <p>Game alerts: if you turn them on, we store what your browser gives us to send them, and basic details about the browser.</p>
      </LegalSection>

      <LegalSection title="On your device">
        <p>A cookie keeps you signed in, as a guest or with an account. It lasts up to 400 days after your last visit.</p>
        <p>A second cookie may be used for a short time to move your guest games into your account.</p>
        <p>Your browser also stores a random ID, your name, your recent games and a few choices, so the app works when you come back.</p>
      </LegalSection>

      <LegalSection title="Why we use it">
        <p>To sign you in, keep a game the same on every phone, work out who owes who, send alerts you asked for, stop abuse and fix problems. We read ratings and comments to improve Mainpot.</p>
        <p>Mainpot can also count basic events, such as a game started or finished, a game that failed to load, or a rating score. These carry scrambled IDs, not your name or email, and may note the kind of site you came from. They are removed from the database after 90 days. A private reporting tool run by Mainpot may copy them and keep them longer.</p>
      </LegalSection>

      <LegalSection title="Who can see it">
        <p>Anyone with a game’s code or invite link can open it and see the names, amounts and history. Share it only with people you trust.</p>
        <p>Members who search for you see only your name and username. Friends, people you have a friend request with and people in your games can also see your picture and bio. Friends you have accepted also see your results: the date and what you won or lost, not the game or who you played with.</p>
      </LegalSection>

      <LegalSection title="Companies that help run Mainpot">
        <p>Supabase stores the database and handles sign-in and sign-in emails, which may go through an email service. Vercel hosts the website and receives your IP address and basic request details. Your browser’s push service delivers alerts. Google handles Google sign-in. GitHub handles anything you post in public issues.</p>
        <p>The website may show a link to support Mainpot. What you do there is covered by that company’s policy. The Android app does not show it.</p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>A guest game is one hosted without an account. It is removed 2 days after it ends, or 7 days after it starts if it is never ended.</p>
        <p>If you sign in after playing as a guest, in the same browser or app, your games and seats move to your account. Games you hosted are then kept. A game hosted by someone without an account is still removed, and your result in it goes too.</p>
        <p>Account information and games are kept until you ask us to delete them.</p>
        <p>Alerts are removed when you turn them off, or when your browser tells us they no longer work. Counters used to stop abuse are removed after about 2 days.</p>
      </LegalSection>

      <LegalSection title="Your choices">
        <p>You can use Mainpot without an account. You do not have to add a bio, a rating or a comment.</p>
        <p>With an account, you can export your data in “Settings” on your “You” page. The export leaves out the detailed buy-in, cash-out and payment records.</p>
        <p>You can ask us to delete your account or information. Some game records stay. See <Link className={link} href="/delete-account">Delete your account or data</Link>.</p>
      </LegalSection>

      <LegalSection title="Security and age">
        <p>We use access controls to protect your information, but no online service is completely secure. Mainpot is for people 18 and older.</p>
      </LegalSection>

      <LegalSection title="Changes and contact">
        <p>If this policy changes, we will change the date above. For privacy questions, email <a className={link} href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>
      </LegalSection>
    </LegalPage>
  );
}
