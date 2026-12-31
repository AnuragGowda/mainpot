"use client";

import { useEffect, useRef } from "react";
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
        With Mainpot, friends scan a code, rebuys take one tap, a wrong count shows before anyone pays, and everyone sees who pays whom.
      </p>
      <div className="st">
        <canvas aria-hidden="true" />
        <div className="tabs" role="group" aria-label="Example">
          <button type="button" aria-pressed="false">Without Mainpot</button>
          <button type="button" aria-pressed="false">With Mainpot</button>
        </div>
        <button className="ctl" type="button">Pause</button>
        <p className="cap t" />
        <div className="mid t off" aria-hidden="true"><strong /><span /></div>
        <div className="clk t off" aria-hidden="true" />
        <div className="pk no" aria-hidden="true"><svg className="ace" viewBox="60 0 330 378" /></div>
        <div className="qr t off" aria-hidden="true"><QRCodeSVG value={SITE_URL} size={124} /></div>
        <div className="req t off" aria-hidden="true"><span /><i>Approve</i></div>
        <div className="end off">
          <div className="how" role="group" aria-label="Payment method">
            <button type="button" aria-pressed="true">Pay each other</button>
            <button type="button" aria-pressed="false">All through Sam</button>
          </div>
          <div className="pays" />
          <div className="try"><p>Try changing the final chips</p></div>
        </div>
      </div>
    </div>
  );
}
