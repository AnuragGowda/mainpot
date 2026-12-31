import Ace, { type AcePose } from "@/components/Ace";

/** Ace in a spot of his own, so he never covers anything: upright, cut off at its bottom edge. */
export default function AcePeek({ pose, className = "" }: { pose?: AcePose; className?: string }) {
  return <div className={`ace-spot ${className}`} data-spot="bottom" aria-hidden="true"><Ace pose={pose} /></div>;
}
