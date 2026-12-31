import type { Undoable } from "@/components/GameRoom/use-undo";

/** The reversible action on screen, along the bottom. */
export default function UndoBar({ undoable, undo }: { undoable: Undoable | null; undo: () => Promise<void> }) {
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-0 z-10 mx-auto w-full max-w-md px-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      {undoable ? (
        <div className="pointer-events-auto flex min-h-[50px] items-center justify-between gap-3 rounded-xl bg-gray-950 pr-1.5 pl-4 text-white">
          <span className="min-w-0">{undoable.message}</span>
          <button type="button" onClick={() => void undo()} className="min-h-11 shrink-0 rounded-lg px-3 font-bold focus-visible:outline-2 focus-visible:outline-white">Undo</button>
        </div>
      ) : null}
    </div>
  );
}
