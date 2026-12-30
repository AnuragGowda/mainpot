import { useId } from "react";
import { SPADE_PATH } from "@/lib/spade";


/** The "mainpot" wordmark: a spade dots the i and a chip stands in for the o. */
export default function Logo({ animate = false, className }: { animate?: boolean; className?: string }) {
  const mask = useId();
  return (
    <span className={["mp-logo", animate ? "mp-logo-in" : "", className ?? ""].join(" ")} role="img" aria-label="Mainpot">
      <span aria-hidden="true">
        ma
        <span className="mp-logo-i">
          ı
          <svg className="mp-logo-spade" viewBox="0 0 24 25">
            <path d={SPADE_PATH} fill="currentColor" />
          </svg>
        </span>
        np
      </span>
      <svg className="mp-logo-chip" viewBox="0 0 48 48" aria-hidden="true">
        <mask id={mask}>
          <path fill="#fff" d="M0 0h48v48H0z" />
          <circle cx="24" cy="24" r="9" fill="#000" />
        </mask>
        <g mask={`url(#${mask})`}>
          <circle cx="24" cy="24" r="24" fill="currentColor" />
          <circle cx="24" cy="24" r="18.5" fill="none" stroke="var(--mp-logo-light, #d9b8e8)" strokeWidth="6.5" strokeDasharray="9.7 9.67" transform="rotate(-105 24 24)" />
        </g>
      </svg>
      <span aria-hidden="true">t</span>
    </span>
  );
}
