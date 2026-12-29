import type { ReactNode } from "react";

export const PENCIL_CIRCLE_PATH =
  "M62 4 C42 3 2 10 2 24 C2 39 61 39 86 28 C106 19 99 3 72 3 C54 3 32 8 25 11";

/** Hand-drawn pencil oval matching the homepage mascot's red pencil mark. */
export default function PencilCircle({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`relative inline-flex items-center gap-1 px-1.5 font-bold tabular-nums ${className}`}>
      {children}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        fill="none"
        className="pointer-events-none absolute -inset-x-[0.55em] -inset-y-[0.35em] h-[calc(100%+0.7em)] w-[calc(100%+1.1em)]"
      >
        <path
          d={PENCIL_CIRCLE_PATH}
          pathLength={1}
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.65"
        />
      </svg>
    </span>
  );
}
