export type AcePose = "neutral" | "walk" | "won" | "lost";

/** Reserves the space of the card character, which is not drawn yet. */
export default function Ace({ pose, className }: { pose: AcePose; className: string }) {
  return <div aria-hidden="true" data-ace={pose} className={`shrink-0 ${className}`} />;
}
