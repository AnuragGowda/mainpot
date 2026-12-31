import Ace, { type AcePose } from "@/components/Ace";

/**
 * The table edge with Ace on it, along the bottom of a quiet screen. Put it last in a column
 * at least a screen tall: it takes only the room nothing else wants, and shows nothing in too little.
 */
export default function AceScene({ pose }: { pose: AcePose }) {
  return (
    <div className="ace-scene" aria-hidden="true">
      <div><Ace pose={pose} className="ace-host" /></div>
    </div>
  );
}
