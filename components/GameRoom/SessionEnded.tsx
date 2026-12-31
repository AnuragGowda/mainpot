import Link from "next/link";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";

/** Shown in place of the table once this browser's session is gone. */
export default function SessionEnded({ code, guest, onRejoin }: { code: string; guest: boolean; onRejoin: () => void }) {
  return (
    <main tabIndex={-1} id="main-content" className="flex min-h-screen flex-col items-center justify-center px-4 py-16 sm:px-6">
      <Card padding="lg" className="w-full max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
          {guest ? "Your guest session ended" : "Sign in again to get your seat back"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-gray-600">
          {guest
            ? "This browser can’t get your old seat back. Join again under a new name and ask the host to check the old one."
            : "Your seat and its amounts are still on the table."}
        </p>
        <div className="mt-6 grid">
          {guest ? (
            <Button fullWidth onClick={onRejoin}>Join again</Button>
          ) : (
            <Link href={`/signin?next=${encodeURIComponent(`/game/${code}`)}`} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-gray-950 px-4 font-medium text-white">
              Sign in
            </Link>
          )}
        </div>
      </Card>
    </main>
  );
}
