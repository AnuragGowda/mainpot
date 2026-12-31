import Ace, { type AcePose } from "@/components/Ace";

/** Ace in a spot of his own, so he never covers anything: upright, cut off at its bottom edge. */
export default function AcePeek({ spot, pose, className = "" }: { spot: "bottom"; pose?: AcePose; className?: string }) {
  return <div className={`ace-spot ${className}`} data-spot={spot} aria-hidden="true"><Ace pose={pose} /></div>;
}
