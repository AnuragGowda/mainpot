import { ArrowUp, ChevronDown } from "lucide-react";
import Link from "next/link";
import Ace from "@/components/Ace";
import BrandHomeLink from "@/components/BrandHomeLink";
import { facts } from "@/components/home/HomePageBody";
import HomeStory from "@/components/home/HomeStory";
import SiteFooter from "@/components/SiteFooter";
import styles from "@/components/public-paper.module.css";
import "@/components/home/home.css";
import "@/components/home/landing.css";

/** a: the purple top, full screen. b: a payment list up front. c: the example starts on the first screen. */
export type Version = "a" | "b" | "c";

// The end of the night the example below plays through.
const payments = [["Alex pays Maya", "$40"], ["Jordan pays Maya", "$10"], ["Jordan pays Sam", "$10"]];

export default function Landing({ version }: { version: Version }) {
  const ace = (
    <span className="lp-ace">
      <Ace entrance="pop" tappable label="Ace, the Mainpot card" />
    </span>
  );
  const see = <a href="#example" className="lp-see">See an example <ChevronDown aria-hidden="true" /></a>;
  return (
    <div className={styles.page}>
      <main tabIndex={-1} id="main-content">
        <div className={`hp lp lp-${version}`}>
          <section className="lp-first" aria-labelledby="home-heading">
            <div className="hp-bar">
              <BrandHomeLink />
              <Link href="/signin">Sign in</Link>
            </div>
            <h1 id="home-heading">
              <span>Enjoy poker night.</span> <span>We’ll keep track.</span>
            </h1>
            <p className="lp-lead">Buy-ins, chip counts, who owes who.<br />Free. No app needed, no sign-up.</p>
            {version === "a" ? ace : null}
            {version === "b" ? (
              <div className="lp-night">
                {ace}
                <div className="lp-card">
                  <p>How a night ends: $240 in, $240 counted.</p>
                  <ul aria-label="Example payments">
                    {payments.map(([who, amount]) => <li key={who}><span>{who}</span><span>{amount}</span></li>)}
                  </ul>
                </div>
              </div>
            ) : null}
            <div className="lp-go">
              <Link href="/create" className="lp-host">Host a game</Link>
              <Link href="/join" className="lp-join">Join a game</Link>
              {version === "c" ? null : see}
            </div>
            {version === "c" ? <div className="lp-edge">{see}{ace}</div> : null}
          </section>
          <section id="example" className="lp-example" aria-label="Example">
            <HomeStory />
            <div className="lp-back">
              <Link href="/create" className="lp-host">Host a game</Link>
              <a href="#top" className="lp-join"><ArrowUp aria-hidden="true" /> Top</a>
            </div>
          </section>
          <div className="hp-why">
            {facts.map((fact) => <p key={fact.title}><b>{fact.title}</b>{fact.text}</p>)}
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
