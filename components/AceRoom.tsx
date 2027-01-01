import Ace, { type AcePose } from "@/components/Ace";

/** Ace in the middle of the room a column has left over. Put it last: it moves nothing, and is empty in too little. */
export default function AceRoom({ pose = "neutral" }: { pose?: AcePose }) {
  return (
    <div className="ace-room" aria-hidden="true">
      <div><Ace pose={pose} /></div>
    </div>
  );
}
