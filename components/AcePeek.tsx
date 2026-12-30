import Ace, { type AcePose } from "@/components/Ace";

/**
 * Ace placed in a spot of his own, so he never covers anything. "bottom", "top"
 * and "right" show part of him past that edge, "tilt" leans him and "lie" lays
 * him on his side.
 */
export default function AcePeek({ spot, pose, className = "" }: { spot: "bottom" | "top" | "right" | "tilt" | "lie"; pose?: AcePose; className?: string }) {
  return <div className={`ace-spot ${className}`} data-spot={spot} aria-hidden="true"><Ace pose={pose} /></div>;
}
