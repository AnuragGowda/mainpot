"use client";

import { useEffect, useRef } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { SITE_URL } from "@/lib/site";
import { startStory } from "./story";

/** The animated example. The markup is static; the script moves it. */
export default function HomeStory() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => startStory(root.current!), []);
  return (
    <div ref={root}>
      {/* "See an example" puts focus here. */}
      <h2 id="example-heading" className="sr-only" tabIndex={-1}>An example night</h2>
      <p className="sr-only">
        An example game. Without Mainpot, everyone pays the host, rebuys arrive by text and the host ends up $20 short.
        With Mainpot, friends scan a code to join, nobody pays until the end, rebuys take one tap, a wrong count shows before anyone pays,
        and everyone sees who pays whom, by Venmo, Zelle or cash.
      </p>
      <div className="st">
        <canvas aria-hidden="true" />
        <div className="tabs" role="group" aria-label="Example">
          <button type="button" aria-pressed="false">Without Mainpot</button>
          <button type="button" aria-pressed="false">With Mainpot</button>
        </div>
        <button className="ctl" type="button" aria-label="Play">
          <Play aria-hidden="true" /><Pause aria-hidden="true" /><RotateCcw aria-hidden="true" />
        </button>
        {/* The caption and the table: the example plays while this is on screen. */}
        <div className="view" aria-hidden="true" />
        <p className="cap t" />
        <div className="mid t off" aria-hidden="true"><strong /><span /></div>
        <div className="pk no" aria-hidden="true"><svg className="ace" viewBox="60 0 330 378" /></div>
        {/* Real codes never have a zero, so nobody can type this one into a stranger's game. */}
        <div className="qr t off" aria-hidden="true"><QRCodeSVG value={SITE_URL} size={124} /><span>Or type this code</span><strong>K7PM0Q</strong></div>
        <div className="req t off" aria-hidden="true"><b>Alex wants to rebuy $40</b><span>No</span><i>Approve</i></div>
        <div className="end off">
          <div className="how" role="group" aria-label="Payment method">
            <button type="button" aria-pressed="true">Pay each other</button>
            <button type="button" aria-pressed="false">All through Sam</button>
          </div>
          <div className="pays" />
          <p className="by">Venmo, Zelle or cash.</p>
          <div className="try"><p>Try changing the final chips</p></div>
        </div>
      </div>
    </div>
  );
}
