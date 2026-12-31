import Ace from "@/components/Ace";
import Button from "@/components/ui/Button";

/** The host's table before anyone else is at it. Ace takes only the room the words and button leave. */
export default function NobodyYet({ action, onAction }: { action: string; onAction: () => void }) {
  return (
    <div className="flex flex-[1_0_auto] flex-col items-center justify-center py-3 text-center">
      <div aria-hidden="true" className="max-h-32 w-full flex-1 [container-type:size]">
        <div className="hidden [@container(min-height:7.5rem)]:block"><Ace pose="worry" className="mx-auto w-24" /></div>
      </div>
      <p className="text-lg font-semibold">Nobody’s here yet</p>
      <Button className="mt-3" aria-haspopup="dialog" onClick={onAction}>{action}</Button>
    </div>
  );
}
