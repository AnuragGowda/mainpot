import Ace from "@/components/Ace";
import { acePaths } from "@/components/ace/animate";

/** Pops up from behind the plum's lower edge. Drawn by the server too, so without script he is simply there. */
export default function HeroAce() {
  return (
    <span className="hp-ace">
      <Ace entrance="pop" tappable label="Ace, the Mainpot card">
        {acePaths("neutral").map((d, i) => <path key={i} d={d} fill={`var(${i === 0 || i === 5 ? "--ace-body" : "--ace-face"})`} fillRule={i === 1 ? "evenodd" : undefined} />)}
      </Ace>
    </span>
  );
}
