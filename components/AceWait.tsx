import Ace from "@/components/Ace";

/** A screen still loading. Ace shows only once it has taken half a second. */
export default function AceWait({ label, className = "" }: { label: string; className?: string }) {
  return (
    <div role="status" aria-label={label} className={`ace-wait flex justify-center ${className}`}>
      <Ace pose="around" className="w-20" />
      <span className="sr-only">{label}…</span>
    </div>
  );
}
